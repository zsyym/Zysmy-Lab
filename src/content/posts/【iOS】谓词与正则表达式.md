---
title: "iOS 谓词（NSPredicate）与正则表达式实践"
publishedDate: 2026-06-14
updatedDate: 2026-11-30
description: "梳理 Foundation 框架中 NSPredicate 谓词过滤与组合语法、正则表达式字符类与贪婪/懒惰匹配、OC 双反斜杠转义规则，以及 NSPredicate 与 NSRegularExpression 的工程选型。"
tags: ["Foundation", "Objective-C"]
category: "Objective-C 核心"
---

## 一、前言

在登录注册、表单校验与本地列表筛选等高频 iOS 业务场景中，我们经常需要验证账号、手机号、邮箱格式，或按多条件过滤模型数组。Foundation 框架提供的 **`NSPredicate`**（谓词）和 **`NSRegularExpression`**（正则表达式）正是处理这类逻辑过滤与文本匹配的核心工具。

---

## 二、谓词（`NSPredicate`）

`NSPredicate` 用于定义一个逻辑条件表达式，既可以判断单个对象是否满足条件（`evaluateWithObject:`），也可以直接对 `NSArray` / `NSSet` 进行条件过滤。

### 1. 三种创建方式

```objc
// 1. 格式化字符串（最常用）
NSPredicate *p1 = [NSPredicate predicateWithFormat:@"name == %@", @"Zysmy"];

// 2. Block 谓词（适合复杂自定义逻辑，支持类型安全与编译检查）
NSPredicate *p2 = [NSPredicate predicateWithBlock:^BOOL(NSDictionary *obj, NSDictionary *bindings) {
    return [obj[@"age"] integerValue] > 18;
}];

// 3. 常量布尔值谓词（始终返回 YES 或 NO）
NSPredicate *alwaysTrue = [NSPredicate predicateWithValue:YES];
```

> **安全提醒**：构建格式字符串时，**永远使用 `%@` / `%d` 占位符传参**，不要用 `stringWithFormat:` 直接拼用户输入，防止特殊引号引发谓词语法解析崩溃或注入问题；若动态传入属性名（KeyPath），则使用 `%K` 占位符。

### 2. 常用运算符与匹配关键字

| 关键字 | 作用 | 示例 |
| --- | --- | --- |
| `BETWEEN {a, b}` | 闭区间范围判断 | `age BETWEEN {18, 30}` |
| `IN` | 集合包含判断 | `city IN {'Beijing', 'Shanghai'}` |
| `BEGINSWITH` | 前缀匹配（`[c]` 忽略大小写，`[d]` 忽略变音符） | `name BEGINSWITH[cd] 'tom'` |
| `ENDSWITH` | 后缀匹配 | `email ENDSWITH[c] '@gmail.com'` |
| `CONTAINS` | 子串包含 | `title CONTAINS[cd] 'ios'` |
| `LIKE` | 通配符模糊匹配（`*` 匹配任意多字符，`?` 匹配单字符） | `name LIKE '*app*'` |
| `MATCHES` | **整串正则表达式匹配** | `email MATCHES %@` |
| `AND` / `OR` / `NOT` | 逻辑与、或、非 | `age >= 18 AND city == 'Beijing'` |

组合多个谓词可使用 `NSCompoundPredicate`：

```objc
NSPredicate *agePred = [NSPredicate predicateWithFormat:@"age >= %d", 18];
NSPredicate *namePred = [NSPredicate predicateWithFormat:@"name BEGINSWITH[c] %@", @"a"];
NSPredicate *combined = [NSCompoundPredicate andPredicateWithSubpredicates:@[agePred, namePred]];
```

### 3. 数组过滤示例

```objc
NSArray *people = @[
    @{@"name": @"Tom", @"age": @25},
    @{@"name": @"Jerry", @"age": @15},
    @{@"name": @"Anna", @"age": @30}
];
NSPredicate *adultPred = [NSPredicate predicateWithFormat:@"age >= %d", 18];
NSArray *adults = [people filteredArrayUsingPredicate:adultPred];
// 结果：Tom, Anna
```

---

## 三、正则表达式核心语法

正则表达式是一种通用的文本模式描述语言，在 iOS 中遵循 ICU 正则引擎规范。

### 1. 常用字符类

| 语法 | 含义 | 示例 |
| --- | --- | --- |
| `.` | 除换行符外的任意单个字符 | `a.c` 匹配 `abc`、`a1c` |
| `\d` / `\D` | 数字 `[0-9]` / 非数字 | `\d{4}` 匹配 4 位数字 |
| `\w` / `\W` | 单词字符 `[A-Za-z0-9_]` / 非单词字符 | `\w+` |
| `\s` / `\S` | 空白字符（空格、Tab、换行） / 非空白 | `\s+` |
| `[...]` / `[^...]` | 字符集合 / 排除集合 | `[aeiou]`、`[^0-9]` |
| `[\u4e00-\u9fa5]` | 常用中文汉字范围 | 匹配中文姓名 |

### 2. 量词、贪婪模式与懒惰模式

- `*`：0 次或多次；`+`：1 次或多次；`?`：0 次或 1 次；
- `{n}`：恰好 `n` 次；`{n,}`：至少 `n` 次；`{n,m}`：`n` 到 `m` 次。

正则量词默认采用**贪婪模式（尽可能多匹配）**；在量词后紧跟 `?` 即可切换为**懒惰模式（尽可能少匹配）**：

```objc
NSString *html = @"<b>bold</b> and <i>italic</i>";

// 贪婪模式：@"<.+>"  → 从第一个 < 一直吞到最后一个 >，整段作为一个结果：
// 结果：@[@"<b>bold</b> and <i>italic</i>"]

// 懒惰模式：@"<.+?>" → 遇到最近的 > 即停止，精准拆分每个标签：
// 结果：@[@"<b>", @"</b>", @"<i>", @"</i>"]
```

### 3. Objective-C 中的双反斜杠转义规则

在 Objective-C 字符串字面量 `@"..."` 中，单个 `\` 会先被编译器解释为字符串转义符。因此如果想把字面正则 `\.` 或 `\d` 传给正则引擎，必须多写一层反斜杠写成 `\\.` 和 `\\d`：

```objc
// 常见格式校验正则（用于 NSPredicate MATCHES 时默认全串匹配；用于 NSRegularExpression 建议加 ^ 与 $ 锚点）
NSString *phonePattern = @"^1[3-9]\\d{9}$";
NSString *emailPattern = @"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$";
NSString *idCardPattern = @"^\\d{6}(18|19|20)\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])\\d{3}[\\dXx]$";
```

---

## 四、工程实战：`NSPredicate` vs `NSRegularExpression`

### 1. 使用 `NSPredicate` 做单值整串校验

适合登录注册表单中的一次性合法性判断：

```objc
- (BOOL)isValidEmail:(NSString *)email {
    if (email.length == 0) return NO;
    NSString *pattern = @"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$";
    NSPredicate *predicate = [NSPredicate predicateWithFormat:@"SELF MATCHES %@", pattern];
    return [predicate evaluateWithObject:email];
}
```

### 2. 使用 `NSRegularExpression` 做子串提取、批量替换与高性能复用

`NSPredicate` 每次构造都会重新解析规则且只支持“是否全串匹配”；如果需要**提取多个子串、获取匹配位置 `NSRange`、高亮富文本或循环高频校验**，应当使用可预编译复用的 `NSRegularExpression`：

```objc
NSError *error = nil;
NSRegularExpression *regex = [NSRegularExpression regularExpressionWithPattern:@"<.+?>"
                                                                       options:0
                                                                         error:&error];
NSString *text = @"<b>bold</b> and <i>italic</i>";
NSArray<NSTextCheckingResult *> *matches =
    [regex matchesInString:text options:0 range:NSMakeRange(0, text.length)];

for (NSTextCheckingResult *match in matches) {
    NSLog(@"匹配标签：%@", [text substringWithRange:match.range]);
}
```

| 选型维度 | `NSPredicate (MATCHES)` | `NSRegularExpression` |
| --- | --- | --- |
| 核心定位 | 布尔整串校验、集合对象过滤 | 文本搜索、分组提取、批量替换 |
| 复用性能 | 语法简洁，适合低频表单校验 | 可编译缓存单例，适合高频或大文本处理 |
| 能力支持 | 仅返回 `BOOL` | 返回所有 `NSRange`、捕获组与替换结果 |
