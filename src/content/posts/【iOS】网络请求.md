---
title: "NSURLSession 网络请求与 JSON 解析"
series: "iOS 网络编程"
order: 1
publishedDate: 2026-07-18
updatedDate: 2026-11-30
description: "梳理 iOS 原生网络请求完整链路：NSURL 与 NSURLComponents、NSURLRequest、NSURLSession 三种配置模式、DataTask、Block 与 Delegate 回调对比、会话生命周期防泄漏及 NSJSONSerialization。"
tags: ["网络", "Objective-C"]
category: "并发与网络"
---

## 一、整体数据流向

在 Objective-C 中使用系统原生框架完成一次 HTTP 网络请求，核心由以下对象依次协作完成：

```plaintext
NSURL（目标地址）
   ↓
NSURLRequest / NSMutableURLRequest（封装方法、Header、Body、超时与缓存策略）
   ↓
NSURLSession（会话调度器，负责连接复用、配置与任务管理）
   ↓
NSURLSessionDataTask（具体的一次请求任务，调用 resume 发出）
   ↓
Block（completionHandler）或 Delegate（分段接收 NSData）
   ↓
校验 NSError 与 HTTP 状态码 → NSJSONSerialization 反序列化为字典/数组 → 主线程更新 UI
```

形象地说：`NSURL` 是收件地址，`NSURLRequest` 是贴好邮票与附言的信封，`NSURLSession` 是邮局，`NSURLSessionDataTask` 是本次寄出的具体包裹，回调是签收通知，而 `NSJSONSerialization` 就是拆包解析数据。

---

## 二、`NSURL` 与 `NSURLComponents`

`NSURL` 用于表示网络地址或本地文件路径：

```objc
// 简单地址直接构建
NSURL *url = [NSURL URLWithString:@"https://api.example.com/users"];

// 包含中文或特殊字符时需做百分号编码，否则 URLWithString: 会返回 nil
NSString *rawString = @"https://api.example.com/search?q=你好";
NSString *encodedString = [rawString stringByAddingPercentEncodingWithAllowedCharacters:
    [NSCharacterSet URLQueryAllowedCharacterSet]];
NSURL *url2 = [NSURL URLWithString:encodedString];
```

以天气查询接口 `https://api.weather.com/v1/current?city=Beijing&key=xxx&lang=zh` 为例，由协议（`https://`）、主机名（`api.weather.com`）、接口路径（`/v1/current`）和查询参数（Query）四部分构成。

**工程建议**：
- `GET` 请求通常将参数拼在 URL Query 中，`POST` 请求通常将参数编码写入 `HTTPBody`。
- 拼接多参数 URL 时，优先使用 `NSURLComponents` + `NSURLQueryItem`，避免手拼字符串漏编码或引入特殊字符歧义：

```objc
NSURLComponents *components = [NSURLComponents componentsWithString:@"https://api.example.com/search"];
components.queryItems = @[
    [NSURLQueryItem queryItemWithName:@"q" value:@"你好世界"],
    [NSURLQueryItem queryItemWithName:@"page" value:@"1"]
];
NSURL *safeURL = components.URL; // 自动完成标准百分号编码
```

---

## 三、`NSURLRequest` 与 `NSMutableURLRequest`

`NSURLRequest` 不可变，适合默认配置的简单 `GET`；需要配置请求方法、请求头或请求体时使用子类 `NSMutableURLRequest`：

```objc
NSURL *url = [NSURL URLWithString:@"https://api.example.com/users/1"];
NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
request.HTTPMethod = @"GET";
request.timeoutInterval = 15.0;
[request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
[request setValue:@"Bearer xxx-token-xxx" forHTTPHeaderField:@"Authorization"];
```

| 常用属性 | 说明 |
| --- | --- |
| `HTTPMethod` | 请求方法，如 `@"GET"` / `@"POST"` / `@"PUT"` / `@"DELETE"` |
| `allHTTPHeaderFields` | HTTP 请求头字典，通过 `setValue:forHTTPHeaderField:` 设置 |
| `HTTPBody` | `NSData` 类型的请求体（常放 JSON 或表单序列化数据） |
| `timeoutInterval` | 单次请求超时时间（秒） |
| `cachePolicy` | 缓存策略（如 `NSURLRequestReloadIgnoringLocalCacheData` 忽略本地缓存） |

---

## 四、`NSURLSession` 与三种配置模式

`NSURLSession` 负责真正发起与管理网络任务（`DataTask`、`UploadTask`、`DownloadTask`）：

```objc
// 1. 系统全局共享单例：最轻量，适合普通请求
NSURLSession *shared = [NSURLSession sharedSession];

// 2. 自定义配置会话：统一配置超时、蜂窝权限、公共 Header 等
NSURLSessionConfiguration *config = [NSURLSessionConfiguration defaultSessionConfiguration];
config.timeoutIntervalForRequest = 20.0;
config.allowsCellularAccess = YES;
NSURLSession *customSession = [NSURLSession sessionWithConfiguration:config];

// 3. 带代理的会话：用于流式接收、进度监控或自定义 TLS 校验
NSURLSession *delegateSession = [NSURLSession sessionWithConfiguration:config
                                                              delegate:self
                                                         delegateQueue:nil];
```

**优先级说明**：`NSURLRequest` 是单次请求级配置，`NSURLSessionConfiguration` 是整个会话级配置；同一项配置同时存在时，单次 `Request` 的设置会覆盖 `SessionConfiguration`。

**三种 `NSURLSessionConfiguration` 对比**：
- `defaultSessionConfiguration`：启用磁盘缓存、Cookie 与凭据存储，日常业务默认选择。
- `ephemeralSessionConfiguration`：仅驻留内存，不落盘，销毁即清空（类似无痕模式）。
- `backgroundSessionConfigurationWithIdentifier:`：交给系统独立守护进程传输，支持 App 退到后台继续上传/下载大文件。

> **重要内存避坑**：`sessionWithConfiguration:delegate:delegateQueue:` 会对 **`delegate` 形成强引用**！如果视图控制器把 `delegateSession` 存为强属性且不释放，就会形成 `VC → Session → VC` 的循环引用。务必在任务结束或不再使用会话时调用 `[session finishTasksAndInvalidate]` 或 `[session invalidateAndCancel]` 打破强引用。

---

## 五、`NSURLSessionDataTask` 与两种回调方式

```objc
NSURLSessionDataTask *task = [shared dataTaskWithRequest:request
                                       completionHandler:^(NSData * _Nullable data,
                                                           NSURLResponse * _Nullable response,
                                                           NSError * _Nullable error) {
    // 回调默认运行在子线程
    if (error) {
        NSLog(@"网络层失败：%@", error.localizedDescription);
        return;
    }

    // 务必检查 HTTP 状态码（404 / 500 不会产生 NSError！）
    NSHTTPURLResponse *httpResponse = (NSHTTPURLResponse *)response;
    if (httpResponse.statusCode < 200 || httpResponse.statusCode >= 300) {
        NSLog(@"服务端异常状态码：%ld", (long)httpResponse.statusCode);
        return;
    }

    // 解析 data 后切回主线程更新 UI
    dispatch_async(dispatch_get_main_queue(), ^{
        self.statusLabel.text = @"加载完成";
    });
}];

// 新建 Task 默认处于挂起态，必须手动 resume 才会真正发出请求
[task resume];
```

### Block 回调 vs Delegate 回调

| 维度 | Block（`completionHandler`） | Delegate（`NSURLSessionDataDelegate`） |
| --- | --- | --- |
| 代码组织 | 集中紧凑，易上手 | 分散在多个代理方法中 |
| 数据到达方式 | 一次性交付完整 `NSData` | 按网络分片多次触发 `didReceiveData:`，需自行累积 |
| 适用场景 | 常规 JSON 增删改查接口 | 下载进度条、大文件流式处理、重定向与证书校验 |
| 回调线程 | 子线程 | 由 `delegateQueue` 决定（传 `nil` 为系统串行后台队列） |

> 两者**互斥**：使用带 `completionHandler` 方法创建的 Task，系统不会触发 `NSURLSessionDataDelegate` 中的数据接收代理回调。

Delegate 方式核心骨架：

```objc
@interface DownloadHandler () <NSURLSessionDataDelegate>
@property (nonatomic, strong) NSMutableData *receivedData;
@end

@implementation DownloadHandler

// 1. 收到响应头时初始化缓冲区并放行数据接收
- (void)URLSession:(NSURLSession *)session
          dataTask:(NSURLSessionDataTask *)dataTask
didReceiveResponse:(NSURLResponse *)response
 completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
    self.receivedData = [NSMutableData data];
    completionHandler(NSURLSessionResponseAllow);
}

// 2. 分片数据到达时持续追加
- (void)URLSession:(NSURLSession *)session
          dataTask:(NSURLSessionDataTask *)dataTask
    didReceiveData:(NSData *)data {
    [self.receivedData appendData:data];
}

// 3. 任务结束时统一解析
- (void)URLSession:(NSURLSession *)session
              task:(NSURLSessionTask *)task
didCompleteWithError:(nullable NSError *)error {
    if (error) {
        NSLog(@"请求失败：%@", error.localizedDescription);
        return;
    }
    NSError *jsonError = nil;
    id jsonObject = [NSJSONSerialization JSONObjectWithData:self.receivedData options:0 error:&jsonError];
    if (!jsonError) {
        NSLog(@"解析结果：%@", jsonObject);
    }
}

@end
```

---

## 六、JSON 解析与序列化（`NSJSONSerialization`）

### 1. 反序列化（`NSData` → OC 集合）

```objc
NSError *error = nil;
id jsonObject = [NSJSONSerialization JSONObjectWithData:data
                                                options:NSJSONReadingMutableContainers
                                                  error:&error];
if (error) {
    NSLog(@"JSON 解析失败：%@", error.localizedDescription);
    return;
}

// 顶层既可能是字典也可能是数组，使用前务必校验类型防止 crash
if ([jsonObject isKindOfClass:[NSDictionary class]]) {
    NSDictionary *dict = (NSDictionary *)jsonObject;
    NSLog(@"name = %@", dict[@"name"]);
} else if ([jsonObject isKindOfClass:[NSArray class]]) {
    NSArray *array = (NSArray *)jsonObject;
    NSLog(@"数组长度：%lu", (unsigned long)array.count);
}
```

### 2. 序列化（OC 集合 → `NSData`）

```objc
NSDictionary *params = @{@"username": @"zysmy", @"role": @"ios"};
if ([NSJSONSerialization isValidJSONObject:params]) {
    NSError *error = nil;
    NSData *bodyData = [NSJSONSerialization dataWithJSONObject:params options:0 error:&error];
    if (!error) {
        request.HTTPBody = bodyData;
    }
}
```

| 常用 Option | 作用 |
| --- | --- |
| `NSJSONReadingMutableContainers` | 解析出的数组和字典为可变类型 |
| `NSJSONReadingMutableLeaves` | 解析出的叶子字符串为可变类型 |
| `NSJSONReadingFragmentsAllowed` | 允许顶层不是数组/字典（例如单个数字或字符串） |
| `NSJSONWritingPrettyPrinted` | 序列化输出带缩进与换行的易读 JSON |

想了解主流第三方库如何基于 `NSURLSession` 做模块化封装，可继续阅读本系列下一篇 [AFNetworking 核心架构与实战封装](/blog/%E3%80%90iOS%E3%80%91AFNetworking/)。
