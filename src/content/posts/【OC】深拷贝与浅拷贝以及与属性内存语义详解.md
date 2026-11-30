---
title: "深拷贝、浅拷贝与属性内存语义详解"
series: "iOS 内存管理"
order: 3
publishedDate: 2026-06-21
updatedDate: 2026-11-30
description: "厘清 Objective-C 深拷贝与浅拷贝的本质区别、不可变与可变集合的 copy/mutableCopy 规则、自定义对象 NSCopying 与 NSSecureCoding 实现，以及 copy/strong/weak/assign 属性修饰语义。"
tags: ["Objective-C", "内存管理"]
category: "Objective-C 核心"
---

## 一、深拷贝与浅拷贝的本质

在 Objective-C 中，拷贝一个对象时存在两种行为：
- **浅拷贝（指针拷贝）**：不分配新对象内存，仅复制指针并使原对象引用计数 `+1`，两个指针指向同一块堆内存。
- **深拷贝（内容拷贝）**：在堆上开辟新的内存空间并复制原对象的内容，生成独立的新对象，修改其一不会影响另一个。

对于系统 Foundation 容器/字符串类（如 `NSString`/`NSMutableString`、`NSArray`/`NSMutableArray`、`NSDictionary`/`NSMutableDictionary`），判断规则非常清晰：

| 源对象类型 | 调用 `copy` | 调用 `mutableCopy` |
| --- | --- | --- |
| 不可变对象（如 `NSString`、`NSArray`） | **浅拷贝**（返回不可变对象，指针相同） | **深拷贝**（返回可变对象，指针不同） |
| 可变对象（如 `NSMutableString`、`NSMutableArray`） | **深拷贝**（返回不可变对象，指针不同） | **深拷贝**（返回可变对象，指针不同） |

可以记住一句核心规律：
- **`copy`** 永远返回**不可变**副本（源本身不可变时直接浅拷贝省内存；源可变时必须深拷贝以保证隔离）；
- **`mutableCopy`** 永远返回**可变**副本，因此无论源是否可变，都必然执行**深拷贝**。

---

## 二、单层深拷贝与完全深拷贝

对集合类（如 `NSArray` / `NSMutableArray`）执行 `copy` 或 `mutableCopy` 时，即使触发了深拷贝，也仅仅是**容器对象本身**重新开辟了内存，容器**内部的元素仍然只是指针拷贝（单层深拷贝）**：

```objc
NSMutableString *str = [NSMutableString stringWithString:@"Tom"];
NSMutableArray *arr1 = [NSMutableArray arrayWithObject:str];
NSMutableArray *arr2 = [arr1 mutableCopy];

// arr1 != arr2（容器是新对象），但 arr1[0] == arr2[0]（内部元素仍是同一个对象）
[str appendString:@" & Jerry"];
NSLog(@"arr2[0] = %@", arr2[0]); // 输出 "Tom & Jerry"，受到影响！
```

### 实现完全深拷贝的两种常用方式

1. **集合专属构造法**（要求内部所有元素均实现 `NSCopying`）：

```objc
NSArray *deepCopyArr = [[NSArray alloc] initWithArray:arr1 copyItems:YES];
```

2. **安全归档与解档（`NSSecureCoding`，iOS 12+ 推荐）**：

早期常用的 `archivedDataWithRootObject:` / `unarchiveObjectWithData:` 已在 iOS 12 废弃，现代工程应让模型遵循 `NSSecureCoding` 并使用带错误处理的归档接口：

```objc
NSError *error = nil;
NSData *data = [NSKeyedArchiver archivedDataWithRootObject:arr1
                                     requiringSecureCoding:YES
                                                     error:&error];
if (!error) {
    NSSet *allowedClasses = [NSSet setWithObjects:[NSArray class], [NSMutableString class], nil];
    NSArray *deepCopy = [NSKeyedUnarchiver unarchivedObjectOfClasses:allowedClasses
                                                            fromData:data
                                                               error:&error];
    NSLog(@"完全深拷贝结果：%@", deepCopy);
}
```

---

## 三、自定义类实现 `NSCopying` 与 `NSMutableCopying`

自定义类默认未实现 `NSCopying`，直接调用 `[obj copy]` 会抛出 `unrecognized selector sent to instance` 崩溃。需要显式遵循协议并重写 `copyWithZone:`：

```objc
@interface Person : NSObject <NSCopying, NSMutableCopying>
@property (nonatomic, copy) NSString *name;
@property (nonatomic, strong) NSMutableString *bio;
@property (nonatomic, assign) NSInteger age;
@end

@implementation Person

- (id)copyWithZone:(NSZone *)zone {
    // 使用 [self class] 保证子类调用 copy 时返回正确的子类实例
    Person *copy = [[[self class] allocWithZone:zone] init];
    copy.name = [self.name copyWithZone:zone];
    // 对可变成员必须执行 mutableCopy，否则直接赋值会让新旧对象共享同一个 NSMutableString！
    copy.bio = [self.bio mutableCopyWithZone:zone];
    copy.age = self.age;
    return copy;
}

- (id)mutableCopyWithZone:(NSZone *)zone {
    Person *copy = [[[self class] allocWithZone:zone] init];
    copy.name = [self.name copyWithZone:zone];
    copy.bio = [self.bio mutableCopyWithZone:zone];
    copy.age = self.age;
    return copy;
}

@end
```

> **常见易错点**：在 `copyWithZone:` 中如果直接写 `copy.bio = self.bio;`，由于 `bio` 是 `strong` 修饰的 `NSMutableString`，新旧 `Person` 实例会指向同一块可变字符串内存，修改拷贝后的对象会反向污染原对象。因此对可变属性务必做 `mutableCopyWithZone:` 隔离。

---

## 四、`@property` 内存语义修饰符详解

### 1. 常用修饰符速查

| 修饰符 | 适用类型 | 引用计数行为 | 对象销毁后行为 |
| --- | --- | --- | --- |
| `strong` | 普通 OC 对象（如 `UIView`、模型、可变集合） | 强引用，引用计数 `+1` | 持有期间不会释放 |
| `copy` | 不可变值类型（`NSString`、`NSArray`、`NSDictionary`）与 `Block` | 赋值时自动调用 `copy` 持有不可变副本 | 持有副本直到重新赋值或自身释放 |
| `weak` | 避免循环引用的 OC 对象（`delegate`、IBOutlet、父视图回指） | 不增加引用计数 | Runtime 自动将其置为 **`nil`**（安全防野指针） |
| `assign` | C 基本数据类型（`NSInteger`、`CGFloat`、`BOOL`、结构体） | 不参与引用计数 | 若误用于 OC 对象，销毁后变为**悬垂指针（野指针）** |

### 2. 为什么 `NSString` 属性要用 `copy` 而不是 `strong`？

看下面的典型踩坑场景：

```objc
@interface User : NSObject
@property (nonatomic, strong) NSString *strongName;
@property (nonatomic, copy) NSString *copyName;
@end

NSMutableString *input = [NSMutableString stringWithString:@"Zysmy"];
User *user = [[User alloc] init];
user.strongName = input;
user.copyName = input;

// 外部修改了原本的 NSMutableString
[input appendString:@"_Lab"];

NSLog(@"strongName = %@", user.strongName); // 输出 "Zysmy_Lab"（被外部意外篡改！）
NSLog(@"copyName   = %@", user.copyName);   // 输出 "Zysmy"（深拷贝隔离，安全！）
```

由于多态机制，外部完全可以把一个 `NSMutableString` 传给声明为 `NSString *` 的属性。使用 `copy` 时：
- 如果传入的是不可变 `NSString`，`copy` 仅做浅拷贝，几乎零开销；
- 如果传入的是 `NSMutableString`，`copy` 会深拷贝出一份不可变快照，彻底阻断外部修改带来的副作用。

### 3. 反例：为什么 `NSMutableArray` / `NSMutableString` 不能用 `copy`？

```objc
@property (nonatomic, copy) NSMutableArray *items; // 错误写法！

self.items = [NSMutableArray array]; // setter 执行 [value copy]，实际存进去的是不可变 NSArray！
[self.items addObject:@"A"];         // 运行时崩溃：-[__NSArray0 addObject:]: unrecognized selector
```

同理，所有可变集合类（`NSMutableArray`、`NSMutableDictionary`、`NSMutableSet`、`NSMutableString`）都**必须使用 `strong`**，而不可变值对象与 Block 使用 `copy`。

关于 `NSString` 在常量区、Tagged Pointer 与堆区下的具体拷贝优化表现，可结合阅读 [NSString 类簇与 Tagged Pointer 解析](/blog/%E3%80%90OC%E3%80%91NSString%E7%B1%BB%E7%B0%87/) 与 [Block 底层原理与内存管理](/blog/%E3%80%90OC%E3%80%91Block/)。
