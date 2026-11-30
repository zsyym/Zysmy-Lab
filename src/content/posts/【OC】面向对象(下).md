---
title: "Objective-C 面向对象（下）：包装类、判等契约、Category 与 Extension"
series: "Objective-C 核心基础"
order: 2
publishedDate: 2026-03-08
updatedDate: 2026-11-30
description: "深入掌握 Objective-C 的 NSNumber/NSValue 包装类、description 调试输出、isEqual: 与 hash 必须成对重写的契约，以及 Category（类别）与 Extension（类扩展）的底层差异。"
tags: ["Objective-C"]
category: "Objective-C 核心"
---

## 一、包装类：`NSNumber` 与 `NSValue`

Objective-C 的集合类（`NSArray`、`NSDictionary`、`NSSet`）只能存放 OC 对象指针，不能直接存放 `int`、`double`、`CGRect` 等 C 基本类型或结构体。Foundation 为此提供了两类包装对象（`NSNumber` 继承自 `NSValue`）：

- **`NSNumber`**：包装数值与布尔基本类型（`int`、`NSInteger`、`float`、`double`、`BOOL`）。现代 Objective-C 推荐使用 `@` 字面量语法：

```objc
NSNumber *n1 = @10;
NSNumber *n2 = @3.14;
NSNumber *n3 = @YES;
NSInteger rawValue = [n1 integerValue]; // 解包回基本类型
```

- **`NSValue`**：包装任意 C 结构体或指针（如 `CGPoint`、`CGRect`、`NSRange`）：

```objc
NSValue *rectVal = [NSValue valueWithCGRect:CGRectMake(0, 0, 100, 50)];
CGRect rect = [rectVal CGRectValue];
```

---

## 二、`description` 与调试可读性

`NSObject` 默认的 `-description` 只返回 `<类名: 内存地址>`。在业务模型中重写 `-description`（以及用于 LLDB `po` 命令的 `-debugDescription`），可以大幅提升日志排查效率：

```objc
- (NSString *)description {
    return [NSString stringWithFormat:@"<Person: name=%@, age=%ld>", self.name, (long)self.age];
}
```

---

## 三、`isEqual:` 与 `hash` 契约

### 1. 默认行为与逻辑判等

`NSObject` 默认的 `isEqual:` 直接比较两个对象的内存地址（等价于 `==`）。在业务中，两个地址不同但核心字段一致的模型对象往往需要视为“逻辑相等”，因此需要重写 `isEqual:`。

### 2. 为什么重写 `isEqual:` 必须同时重写 `hash`？

在 `NSSet` 和 `NSDictionary`（作为 key）等哈希集合中，查找或去重分为两步：
1. 先比较两对象的 **`hash` 值**，如果 `hash` 不同，集合直接判定不等，**根本不会调用 `isEqual:`**；
2. 只有当 `hash` 相同时，才会继续调用 `isEqual:` 确认是否真正相等。

Cocoa 强制约定：**若 `[a isEqual:b] == YES`，则 `[a hash] == [b hash]` 必须成立**（反之不强制要求）。如果只重写 `isEqual:` 不重写 `hash`，两个逻辑相等的对象放进 `NSSet` 会被当成两个不同元素导致去重失效！

### 3. 标准重写模板

```objc
@implementation Person

- (BOOL)isEqual:(id)object {
    if (self == object) {
        return YES;
    }
    if (![object isKindOfClass:[Person class]]) {
        return NO;
    }
    return [self isEqualToPerson:(Person *)object];
}

- (BOOL)isEqualToPerson:(Person *)other {
    if (!other) return NO;
    // 必须处理双方同为 nil 的情况，因为 [nil isEqualToString:nil] 返回 NO！
    BOOL nameEqual = (self.name == other.name) || [self.name isEqualToString:other.name];
    BOOL ageEqual = (self.age == other.age);
    return nameEqual && ageEqual;
}

- (NSUInteger)hash {
    // 对参与 isEqual: 判等的全部核心属性做异或组合
    return [self.name hash] ^ (NSUInteger)self.age;
}

@end
```

> **字符串判等补充**：`isEqualToString:` 专门用于比较两个 `NSString` 的字符序列内容；动态构造的字符串（如 `stringWithFormat:` 生成的堆对象）即使字符完全相同，内存地址也可能不同，因此比较字符串内容永远不能用 `==`。

---

## 四、Category（类别）与 Extension（类扩展）

两者虽然语法相似，但设计目的与生效时机截然不同：
- **Category（类别）**：**运行时**动态合并到类对象中，用来给已有类（含系统类）无侵入扩展公开方法，或按业务域拆分大类实现。
- **Extension（类扩展）**：匿名类别（`@interface ClassName ()`），在**编译期**静态融入原类，用来在 `.m` 文件中声明私有属性、私有成员变量与私有方法。

### 1. Category 实战示例

```objc
// NSString+ZysmyUtil.h（建议加业务前缀防止命名冲突）
#import <Foundation/Foundation.h>

@interface NSString (ZysmyUtil)
/// 判断是否为全空白字符串（注意：向 nil 发消息直接返回 NO，判空需额外检查 nil 或使用类方法）
- (BOOL)zs_isWhitespaceOnly;
/// 类方法：同时安全处理 nil、空串与纯空白串
+ (BOOL)zs_isBlank:(nullable NSString *)str;
/// 去除首尾空格与换行
- (NSString *)zs_trimmed;
@end
```

```objc
// NSString+ZysmyUtil.m
#import "NSString+ZysmyUtil.h"

@implementation NSString (ZysmyUtil)

- (BOOL)zs_isWhitespaceOnly {
    return [self zs_trimmed].length == 0;
}

+ (BOOL)zs_isBlank:(nullable NSString *)str {
    if (!str) return YES;
    return [str zs_trimmed].length == 0;
}

- (NSString *)zs_trimmed {
    return [self stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
}

@end
```

> **高频易错点**：不要在实例方法 `-isBlank` 里写 `if (!self) return YES;` 试图处理 `nil`——Objective-C 向 `nil` 发送任何消息都会在 `objc_msgSend` 第一步直接返回 `0`（即 `NO`），根本不会进入方法体！要同时校验 `nil` 与空白串，必须使用类方法 `+zs_isBlank:` 或 C 内联函数。

### 2. Category 使用的三条红线

1. **禁止重写原类方法**：Category 方法在运行时会被插到原类方法列表前方，从而“覆盖”原实现且无法通过 `super` 调回原类逻辑；多个 Category 同名时以编译链接顺序（Compile Sources 靠后者）为准，极易引发隐蔽 Bug。
2. **不能直接添加实例变量**：因为对象的内存布局在编译期已定型；若确需附加存储，只能借助 Runtime 关联对象（`objc_setAssociatedObject` / `objc_getAssociatedObject`）。
3. **方法名加业务前缀**：避免与系统私有 API 或第三方 SDK 的 Category 方法冲突。

### 3. Extension 示例与特性

```objc
// Person.m
@interface Person ()
@property (nonatomic, assign) NSInteger internalScore; // 编译期自动合成 _internalScore
- (void)recalculateScore;
@end
```

- Extension 只能用于**拥有源码的自定义类**（系统类没有 `.m` 可编译）。
- Extension 中声明的私有方法如果忘记在 `@implementation` 中实现，编译器会发出 `Incomplete implementation` 警告，若运行时调用则触发 `unrecognized selector` 崩溃。

### 4. Category vs Extension 核心对比

| 对比维度 | Category（类别） | Extension（类扩展） |
| --- | --- | --- |
| 生效时机 | **运行时**动态加载合并 | **编译时**静态融入原类 |
| 能否添加实例变量 | 不能（需用关联对象间接实现） | 可以（自动合成 `_ivar`） |
| 适用范围 | 自定义类与系统类（如 `NSString`） | 仅限有源码的自定义类 |
| 核心用途 | 扩展公共工具方法、拆分大类 | 隐藏私有属性与私有方法 |
| 文件形式 | 独立 `.h/.m`（如 `NSString+Util`） | 通常写在原类 `.m` 顶部 |

继续阅读本系列第三篇：[Objective-C Foundation 核心类与集合体系](/blog/%E3%80%90OC%E3%80%91Foundation%E6%A1%86%E6%9E%B6%E8%AF%A6%E8%A7%A3/)。
