---
title: "AFNetworking 核心架构与实战封装"
series: "iOS 网络编程"
order: 2
publishedDate: 2026-10-20
updatedDate: 2026-11-30
description: "梳理 AFNetworking 四大核心模块、AFURLSessionManager 与 AFHTTPSessionManager 职责边界、请求/响应序列化器、完整 GET/POST 实战，以及单例复用防内存泄漏与 HTTPS 安全校验要点。"
tags: ["网络", "Objective-C", "工程实践"]
category: "并发与网络"
---

## 一、核心模块构成

AFNetworking 是 Objective-C 生态中最经典的 `NSURLSession` 封装库，核心源码结构非常清晰，由四大模块组成：

```plaintext
AFNetworking
├── Session Manager      → AFURLSessionManager / AFHTTPSessionManager（会话调度与请求发起）
├── Serialization        → AFURLRequestSerialization / AFURLResponseSerialization（参数编码与响应解析）
├── Security             → AFSecurityPolicy（HTTPS SSL Pinning 证书与公钥校验）
└── Reachability         → AFNetworkReachabilityManager（网络连通性与蜂窝/Wi-Fi 状态监控）
```

## 二、AFURLSessionManager 与 AFHTTPSessionManager

AFNetworking 中负责发请求的两个核心类构成清晰的继承分工：

| 类名 | 继承关系 | 主要职责 | 适用场景 |
| --- | --- | --- | --- |
| `AFURLSessionManager` | 基类（直接封装 `NSURLSession`） | 管理 `NSURLSession`、Task 生命周期、回调代理分发、进度追踪与安全策略 | 大文件上传/下载、自定义 `NSURLRequest`、后台会话 |
| `AFHTTPSessionManager` | 继承自 `AFURLSessionManager` | 在基类之上封装标准 HTTP 方法、请求序列化与响应反序列化 | 日常业务接口的 `GET` / `POST` / `PUT` / `DELETE` 请求 |

## 三、一次完整的 GET 请求拆解

在 `AFHTTPSessionManager` 内部，`GET:`、`POST:` 等便捷方法都会统一转发给 `dataTaskWithHTTPMethod:...` 构造任务并自动调用 `[dataTask resume]`：

```objc
- (NSURLSessionDataTask *)GET:(NSString *)URLString
                   parameters:(nullable id)parameters
                      headers:(nullable NSDictionary<NSString *, NSString *> *)headers
                     progress:(nullable void (^)(NSProgress * _Nonnull))downloadProgress
                      success:(nullable void (^)(NSURLSessionDataTask * _Nonnull, id _Nullable))success
                      failure:(nullable void (^)(NSURLSessionDataTask * _Nonnull, NSError * _Nonnull))failure {
    NSURLSessionDataTask *dataTask = [self dataTaskWithHTTPMethod:@"GET"
                                                        URLString:URLString
                                                       parameters:parameters
                                                          headers:headers
                                                   uploadProgress:nil
                                                 downloadProgress:downloadProgress
                                                          success:success
                                                          failure:failure];
    [dataTask resume];
    return dataTask;
}
```

### 1. 请求与响应序列化器

- **请求序列化器（`requestSerializer`）**：决定 `parameters` 如何编码进 Query 或 HTTPBody。默认是 `AFHTTPRequestSerializer`（URL Query / 表单编码）；若服务端要求 JSON Body，则切换为 `AFJSONRequestSerializer`：

```objc
manager.requestSerializer = [AFJSONRequestSerializer serializer];
manager.requestSerializer.timeoutInterval = 15.0;
[manager.requestSerializer setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
```

- **响应序列化器（`responseSerializer`）**：决定服务端返回的二进制 `NSData` 如何反序列化。默认是 `AFJSONResponseSerializer`（自动解析为 `NSDictionary` / `NSArray`）；也支持切换为 XML、图片或原始二进制流：

```objc
// JSON 接口（默认）
manager.responseSerializer = [AFJSONResponseSerializer serializer];
manager.responseSerializer.acceptableContentTypes = [NSSet setWithObjects:
    @"application/json", @"text/json", @"text/javascript", @"text/plain", nil];

// XML 或图片接口
// manager.responseSerializer = [AFXMLParserResponseSerializer serializer];
// manager.responseSerializer = [AFImageResponseSerializer serializer];
```

### 2. GET 请求示例

```objc
#import <AFNetworking/AFNetworking.h>

- (void)fetchWeatherForCity:(NSString *)city {
    // 工程实践：推荐复用单例 manager（详见下文“工程封装与避坑”）
    AFHTTPSessionManager *manager = [NetworkClient sharedManager];

    NSString *url = @"https://api.weatherapi.com/v1/current.json";
    NSDictionary *parameters = @{
        @"key": @"<YOUR_API_KEY>",
        @"q": city,
        @"lang": @"zh"
    };

    [manager GET:url
      parameters:parameters
         headers:nil
        progress:^(NSProgress * _Nonnull downloadProgress) {
            NSLog(@"下载进度：%.2f%%", downloadProgress.fractionCompleted * 100);
        }
         success:^(NSURLSessionDataTask * _Nonnull task, id _Nullable responseObject) {
            // AFNetworking 默认已在主线程回调 success / failure
            NSLog(@"请求成功：%@", responseObject);
        }
         failure:^(NSURLSessionDataTask * _Nonnull task, NSError * _Nonnull error) {
            NSLog(@"请求失败：%@", error.localizedDescription);
        }];
}
```

各核心参数分工：
- **`URLString`**：目标接口地址（若初始化时设置了 `baseURL`，此处可传相对路径）。
- **`parameters`**：请求参数字典，GET 自动编码为 Query String，POST 由 `requestSerializer` 写入 Body。
- **`headers`**：单次请求附加的 HTTP 请求头（如鉴权 Token），会与 `requestSerializer` 的全局 Header 合并。
- **`progress`**：`NSProgress` 进度回调（**注意：progress 回调在后台队列执行**，更新 UI 需切回主线程）。
- **`success` / `failure`**：成功或失败回调，默认由 AFNetworking 派发到主队列（`completionQueue` 为 `nil` 时默认主队列）。

### 3. POST 请求示例

GET 通常用于幂等地获取资源，参数附在 URL Query 中；POST 常用于提交或修改资源，参数封装在 HTTPBody 中：

```objc
- (void)loginWithUsername:(NSString *)username password:(NSString *)password {
    AFHTTPSessionManager *manager = [NetworkClient sharedManager];
    NSString *urlString = @"https://api.example.com/v1/login";
    NSDictionary *parameters = @{
        @"username": username,
        @"password": password
    };
    NSDictionary *headers = @{
        @"Authorization": @"Bearer <ACCESS_TOKEN>",
        @"Accept": @"application/json"
    };

    [manager POST:urlString
       parameters:parameters
          headers:headers
         progress:nil
          success:^(NSURLSessionDataTask * _Nonnull task, id _Nullable responseObject) {
              NSLog(@"登录成功：%@", responseObject);
          }
          failure:^(NSURLSessionDataTask * _Nonnull task, NSError * _Nonnull error) {
              NSLog(@"登录失败：%@", error.localizedDescription);
          }];
}
```

---

## 四、对比原生 `NSURLSession` 的封装价值

对比本系列上一篇 [NSURLSession 网络请求与 JSON 解析](/blog/%E3%80%90iOS%E3%80%91%E7%BD%91%E7%BB%9C%E8%AF%B7%E6%B1%82/)，原生请求需要业务层自行串联十余个步骤：

```plaintext
原生 NSURLSession 流程：
URL 编码拼接 → 构建 NSMutableURLRequest → 设置 Header/Timeout/Body → 管理 NSURLSession
→ 创建 DataTask → resume → 校验 HTTP 状态码与 NSError → JSON 反序列化 → 切回主线程 → 业务转 Model

AFNetworking 模块化封装：
AFHTTPSessionManager
  ├── RequestSerializer（统一组装 Request、编码参数与 Header）
  ├── NSURLSession（管理底层连接与 Task 调度）
  ├── ResponseSerializer（统一校验状态码与 MIME，自动反序列化）
  └── Success / Failure（自动回主线程，业务层只需专注 Model 转换与状态处理）
```

AFNetworking 并没有发明新的网络协议栈，而是把高频样板流程拆分为可替换的序列化、安全校验与回调管理组件。

---

## 五、工程封装与避坑指南

### 1. 必须复用 `AFHTTPSessionManager` 单例，防止内存泄漏

初学者最容易踩的坑是在每次发起请求时都调用 `[AFHTTPSessionManager manager]`。

由于 `NSURLSession` 会**强引用其 `delegate`**（即 `AFURLSessionManager` 实例本身），而每次调用 `[AFHTTPSessionManager manager]` 都会创建一个新的底层 `NSURLSession`。如果不调用 `invalidateSessionCancelingTasks:resetSession:` 主动销毁会话，每次请求都会泄漏一个 `AFHTTPSessionManager` 及其内部的 `NSURLSession` 对象！

正确做法是通过 `dispatch_once` 封装全局共享单例：

```objc
@implementation NetworkClient

+ (AFHTTPSessionManager *)sharedManager {
    static AFHTTPSessionManager *manager = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        NSURLSessionConfiguration *config = [NSURLSessionConfiguration defaultSessionConfiguration];
        config.timeoutIntervalForRequest = 15.0;
        manager = [[AFHTTPSessionManager alloc] initWithBaseURL:[NSURL URLWithString:@"https://api.example.com"]
                                           sessionConfiguration:config];
        manager.requestSerializer = [AFJSONRequestSerializer serializer];
        manager.responseSerializer = [AFJSONResponseSerializer serializer];
    });
    return manager;
}

@end
```

### 2. HTTPS 证书校验（`AFSecurityPolicy`）与网络监听

- **HTTPS 证书绑定（SSL Pinning）**：对安全性要求高的接口，可配置 `AFSSLPinningModePublicKey` 或 `AFSSLPinningModeCertificate`，防止中间人抓包攻击：

```objc
AFSecurityPolicy *policy = [AFSecurityPolicy policyWithPinningMode:AFSSLPinningModePublicKey];
policy.allowInvalidCertificates = NO;   // 生产环境严禁允许非法证书
policy.validatesDomainName = YES;
manager.securityPolicy = policy;
```

- **网络状态监听**：利用 `AFNetworkReachabilityManager` 在断网或 Wi-Fi/蜂窝切换时给出友好提示或暂停大文件下载：

```objc
AFNetworkReachabilityManager *reachability = [AFNetworkReachabilityManager sharedManager];
[reachability setReachabilityStatusChangeBlock:^(AFNetworkReachabilityStatus status) {
    if (status == AFNetworkReachabilityStatusNotReachable) {
        NSLog(@"当前无网络连接");
    }
}];
[reachability startMonitoring];
```

> **选型补充**：AFNetworking 仓库目前已进入归档维护状态。如果是纯 Objective-C 存量项目或学习 iOS 网络封装思想，它依然是极佳的源码范本；若是现代 Swift 新项目，则推荐直接使用 `URLSession`（async/await）或 Alamofire。
