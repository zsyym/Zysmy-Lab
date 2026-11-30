---
title: "Objective-C 类、父类与元类底层原理"
series: "Objective-C Runtime"
order: 1
publishedDate: 2026-06-21
updatedDate: 2026-11-30
description: "结合 objc4 底层结构梳理对象、类对象与元类的 isa 和 superclass 指向闭环，拆解 ObjC 2.0 class_rw_t/class_ro_t 演进，并逐行推导 isKindOfClass 与 isMemberOfClass 经典面试题。"
tags: ["Objective-C", "Runtime"]
category: "iOS 底层原理"
---

## 一、对象、类与元类的本质

在 Objective-C 中，**一切皆对象**：不仅我们用 `alloc/init` 创建的是实例对象（Instance），类本身（Class）与元类（Meta-Class）在底层同样是结构体对象。

### 1. 对象的底层结构（`objc_object`）

在 `<objc/objc.h>` 中，`id` 是指向 `objc_object` 结构体的指针，其核心首字段就是一个 `isa` 指针：

```c
struct objc_object {
    isa_t isa; // 64 位下为位域联合体 NONPOINTER_ISA，包含类地址与引用计数/标志位
};
typedef struct objc_object *id;
```

### 2. 类的底层演进（ObjC 1.0 → ObjC 2.0）

早期 Objective-C 1.0 公开头文件中的 `objc_class` 将方法列表、成员变量列表直接平铺在结构体里：

```c
// Objective-C 1.0 历史结构（概念直观，但已废弃）
struct objc_class {
    Class isa;
    Class super_class;
    const char *name;
    struct objc_ivar_list *ivars;
    struct objc_method_list **methodLists;
    struct objc_cache *cache;
    struct objc_protocol_list *protocols;
};
```

现代 **Objective-C 2.0（`objc4`）** 中，`objc_class` 继承自 `objc_object`，并将只读编译期数据与运行时动态数据拆分到 `class_ro_t` 与 `class_rw_t` 中：

```cpp
struct objc_class : objc_object {
    // 继承自 objc_object 的 isa（指向元类 Meta-Class）
    Class superclass;          // 指向父类
    cache_t cache;             // 方法缓存哈希表（加速 objc_msgSend）
    class_data_bits_t bits;    // 按位存储指向 class_rw_t 的指针及标志位
};
```

- **`class_ro_t`（Read-Only）**：存放编译期确定的类名、成员变量布局（`ivars`）、原始方法列表、属性与协议列表。
- **`class_rw_t`（Read-Write）**：运行时加载 Category、动态添加方法/属性时使用的可变结构，内部持有指向 `class_ro_t` 的指针。

---

## 二、`isa` 与 `superclass` 经典拓扑闭环

为了把“实例方法”与“类方法”统一纳入同一套 `objc_msgSend` 消息查找机制，Runtime 引入了**元类（Meta-Class）**：
- **实例对象**的 `isa` 指向**类对象**（存放实例方法列表）；
- **类对象**的 `isa` 指向**元类对象**（存放类方法列表）；
- **所有元类**（包括子类元类与父类元类）的 `isa` 都指向**根元类**（`NSObject(meta)`），根元类的 `isa` 指向自身；
- 根类 `NSObject(class)` 的 `superclass` 为 `nil`；
- **最关键的特例**：根元类 `NSObject(meta)` 的 `superclass` 指向 **根类 `NSObject(class)`**！

```plaintext
实例对象 (Instance)            类对象 (Class)                   元类对象 (Meta-Class)
┌──────────────┐   isa     ┌──────────────────┐   isa     ┌───────────────────────┐
│ Subclass obj │ ────────→ │  Subclass class  │ ────────→ │  Subclass meta-class  │───┐
└──────────────┘           └──────────────────┘           └───────────────────────┘   │
                                    │ superclass                     │ superclass     │
                                    ▼                                ▼                │ isa
┌──────────────┐   isa     ┌──────────────────┐   isa     ┌───────────────────────┐   │
│  Super obj   │ ────────→ │   Super class    │ ────────→ │   Super meta-class    │───┤
└──────────────┘           └──────────────────┘           └───────────────────────┘   │
                                    │ superclass                     │ superclass     │
                                    ▼                                ▼                │
┌──────────────┐   isa     ┌──────────────────┐   isa     ┌───────────────────────┐   │
│ NSObject obj │ ────────→ │  NSObject class  │ ────────→ │  NSObject meta-class  │◄──┘
└──────────────┘           └──────────────────┘           └───────────────────────┘
                                    │ ▲                              │   ▲    │
                          superclass│ │          superclass          │   └────┘ isa (指向自身)
                                    ▼ │◄─────────────────────────────┘
                                   nil
```

**为什么要把 `NSObject(meta)` 的 `superclass` 指回 `NSObject(class)`？**
正因为这条闭环，当我们调用一个类方法（例如 `[Person performSelector:...]` 或 `[Person class]`）而在元类链中未找到对应的 `+` 类方法实现时，消息派发会顺着 `NSObject(meta) -> superclass` 找到 `NSObject(class)` 中的同名 `-` 实例方法作为兜底！

---

## 三、`class`、`superclass`、`isKindOfClass:` 与 `isMemberOfClass:` 源码解析

理解下面四个方法在**实例方法（`-`）**与**类方法（`+`）**上的源码差异，就能彻底攻克所有 Runtime 指针面试题：

```objc
// 1. object_getClass(obj) 返回真实的 isa 指向；而 [Class class] 直接返回 self！
- (Class)class {
    return object_getClass(self); // 实例调用：返回类对象
}
+ (Class)class {
    return self;                  // 类对象调用：直接返回自己（不是元类！）
}

// 2. superclass：实例先取类再取父类；类对象直接取自身父类
- (Class)superclass {
    return class_getSuperclass([self class]);
}
+ (Class)superclass {
    return class_getSuperclass(self);
}

// 3. isMemberOfClass: 只做单步精确比对（不沿继承链向上）
- (BOOL)isMemberOfClass:(Class)cls {
    return [self class] == cls;          // 实例的 isa == cls
}
+ (BOOL)isMemberOfClass:(Class)cls {
    return object_getClass((id)self) == cls; // 类对象的 isa（即元类！）== cls
}

// 4. isKindOfClass: 沿 superclass 链循环向上比对
- (BOOL)isKindOfClass:(Class)cls {
    for (Class tcls = [self class]; tcls; tcls = tcls->superclass) {
        if (tcls == cls) return YES;
    }
    return NO;
}
+ (BOOL)isKindOfClass:(Class)cls {
    // 注意起点是 object_getClass(self)，也就是当前类的元类！
    for (Class tcls = object_getClass((id)self); tcls; tcls = tcls->superclass) {
        if (tcls == cls) return YES;
    }
    return NO;
}
```

---

## 四、三道经典面试题逐行推导

假设定义 `GGObject : NSObject`。

### 题目 1：`class` 与 `superclass`

```objc
GGObject *obj = [[GGObject alloc] init];
NSLog(@"%d", [obj class] == [GGObject class]);       // 1 (YES)
NSLog(@"%d", [GGObject superclass] == [NSObject class]); // 1 (YES)
```

**推导**：
1. `[obj class]` 返回 `GGObject` 类对象；`[GGObject class]` 走 `+[NSObject class]` 直接返回 `self` 即 `GGObject` 类对象，两者相等，输出 `1`。
2. `[GGObject superclass]` 走 `+[NSObject superclass]`，调用 `class_getSuperclass(GGObject)`，因为 `GGObject` 本身是类对象（不是元类），它的 `superclass` 直接就是 `NSObject` 类对象，输出 `1`。

### 题目 2：类对象的 `isKindOfClass:` 与 `isMemberOfClass:`

```objc
BOOL res1 = [(id)[NSObject class] isKindOfClass:[NSObject class]];  // 1 (YES)
BOOL res2 = [(id)[NSObject class] isMemberOfClass:[NSObject class]]; // 0 (NO)
BOOL res3 = [(id)[GGObject class] isKindOfClass:[GGObject class]];  // 0 (NO)
BOOL res4 = [(id)[GGObject class] isMemberOfClass:[GGObject class]]; // 0 (NO)
```

**推导**：以上四个调用的接收者都是**类对象**，因此全部走 **`+` 类方法**版本！
1. **`res1`（`YES`）**：起点 `tcls = object_getClass(NSObject) = NSObject(meta)` ≠ `NSObject(class)`；下一轮取 `superclass`，由闭环可知 **`NSObject(meta)->superclass == NSObject(class)`**，命中相等，返回 **`YES`**！
2. **`res2`（`NO`）**：只判断 `NSObject(meta) == NSObject(class)`，不相等，返回 **`NO`**。
3. **`res3`（`NO`）**：查找链为 `GGObject(meta)` → `NSObject(meta)` → `NSObject(class)` → `nil`，整条链都不等于 `GGObject(class)`，返回 **`NO`**。
4. **`res4`（`NO`）**：只判断 `GGObject(meta) == GGObject(class)`，不相等，返回 **`NO`**。

### 题目 3：`object_getClass` 追踪元类链

```objc
Class cls = [GGObject class];              // GGObject(class)
Class meta = object_getClass(cls);         // GGObject(meta)
Class rootMeta = object_getClass(meta);    // NSObject(meta)
Class rootMetaIsa = object_getClass(rootMeta); // NSObject(meta)

NSLog(@"%d", meta == rootMeta);            // 0 (NO)
NSLog(@"%d", rootMeta == rootMetaIsa);     // 1 (YES，根元类 isa 指向自身)
NSLog(@"%d", class_getSuperclass(rootMeta) == [NSObject class]); // 1 (YES，闭环)
```

把“实例调用 `-` 方法从类开始找、类对象调用 `+` 方法从元类开始找，以及 `NSObject(meta)->superclass == NSObject(class)`”这三条规则牢记于心，任何变体题都能一次推对。

下一篇请继续阅读 [Objective-C Runtime 消息发送与转发机制](/blog/%E3%80%90OC%E3%80%91%E7%9A%84%E6%B6%88%E6%81%AF%E5%8F%91%E9%80%81%E6%9C%BA%E5%88%B6/)。
