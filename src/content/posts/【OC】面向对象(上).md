---
title: "Objective-C 面向对象（上）：类、封装、初始化与继承"
series: "Objective-C 核心基础"
order: 1
publishedDate: 2026-03-08
updatedDate: 2026-11-30
description: "系统梳理 Objective-C 面向对象核心语法：类接口与实现、实例方法与类方法、属性封装与点语法本质、Designated Initializer 指定初始化器规范，以及单继承与方法重写。"
tags: ["Objective-C"]
category: "Objective-C 核心"
---

## 一、类与对象

在 Objective-C 中，类是对同一类事物状态（成员变量/属性）与行为（方法）的抽象蓝图，对象则是类在运行时分配出来的具体实例。

定义一个类分为接口部分（`.h`）与实现部分（`.m`）：

```objc
// Person.h — 接口声明（对外暴露的公开契约）
#import <Foundation/Foundation.h>

@interface Person : NSObject
@property (nonatomic, copy) NSString *name;
@property (nonatomic, assign) NSInteger age;

- (void)say:(NSString *)content;
- (NSString *)info;
+ (void)printClassInfo;
@end
```

```objc
// Person.m — 实现部分
#import "Person.h"

@implementation Person

- (void)say:(NSString *)content {
    NSLog(@"%@ 说：%@", self.name, content);
}

- (NSString *)info {
    return [NSString stringWithFormat:@"姓名：%@，年龄：%ld", self.name, (long)self.age];
}

+ (void)printClassInfo {
    NSLog(@"这是一个 Person 类");
}

@end
```

使用点语法与方括号消息发送本质上是等价的（点语法会被编译器翻译为 getter / setter 消息调用）：

```objc
Person *p = [[Person alloc] init];
p.name = @"Tom";       // 等价于 [p setName:@"Tom"];
NSString *n = p.name;  // 等价于 [p name];
```

---

## 二、实例方法与类方法

| 方法类型 | 声明符号 | 调用者 | `self` 指向 | 互调限制 |
| --- | --- | --- | --- | --- |
| 实例方法 | `-` | 实例对象 | 当前实例对象 | 可访问成员变量，也可调用类方法 |
| 类方法 | `+` | 类对象 | 当前类对象 | **不能直接访问实例变量或调用实例方法** |

```objc
+ (void)printClassInfo {
    // 类方法中没有具体实例，访问 _name 或 [self info] 会直接编译报错
    NSLog(@"调用了类方法：%@", self);
}

- (void)showSummary {
    // 实例方法中可以安全调用类方法
    [[self class] printClassInfo];
    NSLog(@"%@", [self info]);
}
```

---

## 三、封装与属性（`@property`）

Objective-C 封装的核心落地机制是 **属性与 Setter / Getter**——既隐藏底层实例变量的存储方式，又允许在不破坏外部调用的前提下插入校验、懒加载、线程同步或 KVO 触发逻辑。

### 1. 自动合成与自定义重写

在现代 Objective-C 中，声明 `@property` 后编译器会自动生成带下划线的实例变量（如 `_name`）以及对应的 Setter 和 Getter：

```objc
@interface Account : NSObject
@property (nonatomic, copy) NSString *username;
@property (nonatomic, assign) NSInteger age;
@property (nonatomic, copy, readonly) NSString *userID; // readonly 只生成 Getter
@end

@implementation Account

// 自定义 Setter：拦截非法年龄赋值
- (void)setAge:(NSInteger)age {
    if (age < 0 || age > 150) {
        _age = 0;
        NSLog(@"年龄越界，已重置为 0");
    } else {
        _age = age;
    }
}

@end
```

### 2. 点语法 vs 直接访问实例变量

- **类外部**：始终通过点语法（`account.age`）访问，严禁使用 `account->_age` 破坏封装。
- **类内部**：常规业务推荐通过 `self.property` 访问以触发懒加载、KVO 与内存语义；但在 **`init` 初始化方法** 与 **`dealloc` 销毁方法** 中，Apple 官方规范建议**直接访问 `_ivar`**，避免对象处于半初始化或正在释放的状态时误触发子类重写的 Setter 或 KVO 回调。

---

## 四、对象创建与指定初始化器（Designated Initializer）

对象创建拆分为两步：`alloc` 在堆上分配清零后的内存并绑定 `isa`，`init` 完成状态初始化：

```objc
- (instancetype)init {
    self = [super init];
    if (self) {
        _name = @"未命名";
        _age = 18;
    }
    return self;
}
```

必须写 `self = [super init]` 并判空，是因为父类初始化可能失败返回 `nil`，或者在类簇场景下返回一个与原分配不同的内部子类实例。

### 指定初始化器规范（重要）

当一个类提供多个带参数初始化方法时，应当选定**参数最全的那个方法作为指定初始化器（Designated Initializer）**，只由它调用 `[super init]`；其余便利初始化器（Secondary Initializer）统一向指定初始化器转发并填入默认值：

```objc
@interface Car : NSObject
@property (nonatomic, copy) NSString *brand;
@property (nonatomic, copy) NSString *model;
@property (nonatomic, copy) NSString *color;

// 指定初始化器（参数最全，负责调用 super）
- (instancetype)initWithBrand:(NSString *)brand
                        model:(NSString *)model
                        color:(NSString *)color NS_DESIGNATED_INITIALIZER;

// 便利初始化器（转发给指定初始化器）
- (instancetype)initWithBrand:(NSString *)brand model:(NSString *)model;
@end

@implementation Car

- (instancetype)initWithBrand:(NSString *)brand
                        model:(NSString *)model
                        color:(NSString *)color {
    self = [super init];
    if (self) {
        _brand = [brand copy];
        _model = [model copy];
        _color = [color copy];
    }
    return self;
}

- (instancetype)initWithBrand:(NSString *)brand model:(NSString *)model {
    return [self initWithBrand:brand model:model color:@"黑色"];
}

- (instancetype)init {
    return [self initWithBrand:@"未知品牌" model:@"标准版" color:@"黑色"];
}

@end
```

这样无论外部调用 `init`、`initWithBrand:model:` 还是完整构造器，所有成员的初始化与拷贝逻辑都收敛在唯一入口中，子类继承时也只需重写指定初始化器即可，不会漏掉任何属性初始化。

---

## 五、单继承与方法重写（Override）

Objective-C 采用**单继承**机制（一个类只能有一个直接父类，多能力组合通过 Protocol 协议实现），绝大多数类最终继承自根类 `NSObject`：

```plaintext
NSObject → Vehicle → Car → SportsCar
```

子类可以重写（Override）父类方法以定制行为，并在需要保留父类原有逻辑时通过 `super` 触发父类实现：

```objc
@interface Bird : NSObject
- (void)move;
@end

@implementation Bird
- (void)move {
    NSLog(@"小鸟在天空飞翔");
}
@end

@interface Ostrich : Bird
@end

@implementation Ostrich
- (void)move {
    NSLog(@"鸵鸟在地面奔跑");
}
- (void)moveAsSuper {
    [super move]; // 从父类方法列表开始查找 move 实现
}
@end
```

继续阅读本系列下一篇：[Objective-C 面向对象（下）：包装类、判等契约、Category 与 Extension](/blog/%E3%80%90OC%E3%80%91%E9%9D%A2%E5%90%91%E5%AF%B9%E8%B1%A1(%E4%B8%8B)/)。
