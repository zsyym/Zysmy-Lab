---
title: "Objective-C Runtime 消息发送与转发机制"
series: "Objective-C Runtime"
order: 2
publishedDate: 2026-06-29
updatedDate: 2026-11-30
description: "结合 objc4 底层逻辑剖析 Objective-C Runtime 的核心能力：objc_msgSend 消息派发、SEL 与 IMP、cache_t 哈希缓存查找、方法列表检索，以及动态方法解析与消息转发三阶段。"
tags: ["Objective-C", "Runtime"]
category: "iOS 底层原理"
---

## 一、什么是 Objective-C Runtime

Objective-C 是一门高度动态化的面向对象语言，许多在 C/C++ 中于编译期确定的行为（方法绑定、类型检查、类结构扩展）都被推迟到了运行时决定，而支撑这套机制的核心引擎就是 **Objective-C Runtime**（一套以 C 与汇编编写的底层运行时库）。

Runtime 的核心能力包括：
- **消息发送与消息转发**（`objc_msgSend` 与三阶段补救机制）
- **方法交换（Method Swizzling）**（运行时替换 `IMP` 实现无侵入埋点或防崩溃）
- **关联对象（Associated Objects）**（在 Category 中动态绑定存储属性）
- **动态创建类与修改类结构**（如 KVO 的 `isa-swizzling`）

---

## 二、`objc_msgSend`、`SEL` 与 `IMP`

在 Objective-C 中，“调用方法”在编译期都会被 Clang 改写为向接收者发送消息的 C 函数调用：

```objc
// 源代码
Person *person = [[Person alloc] init];
[person sayHello];

// 编译后本质等价于（ARM64 需强转函数指针类型以匹配参数/返回值 ABI）
((void (*)(id, SEL))objc_msgSend)(person, @selector(sayHello));
```

### 1. `SEL`（方法选择器）

`SEL` 是方法名的唯一标识符，定义为不透明指针 `typedef struct objc_selector *SEL`。在 Apple Runtime 实现中，`SEL` 的值本质上是唯一化注册后的 C 字符串地址（`sel_getName` 直接返回 `const char *`）。正因为同名方法在全局只对应同一个 `SEL` 地址，Runtime 可以直接用**指针比较（`==`）**替代逐字符比较，极大提升了查找效率：

```objc
SEL sel1 = @selector(sayHello);
SEL sel2 = sel_registerName("sayHello");
// sel1 == sel2 恒为 YES
```

### 2. `IMP`（方法实现指针）

`IMP` 是指向方法具体实现代码的函数指针（`id (*IMP)(id, SEL, ...)`），每个 Objective-C 方法底层都隐式携带两个隐藏参数：`self`（消息接收者）与 `_cmd`（当前方法选择器）。拿到 `IMP` 后可以直接绕过消息查找调用：

```objc
typedef void (*SayHelloIMP)(id, SEL);
SEL sel = @selector(sayHello);
SayHelloIMP imp = (SayHelloIMP)[person methodForSelector:sel];
imp(person, sel);
```

---

## 三、消息发送完整流程

调用 `objc_msgSend(receiver, sel)` 时，Runtime 按以下顺序执行快速路径与慢速路径查找：

```plaintext
objc_msgSend(receiver, sel)
        │
        ├── 1. receiver == nil ? ──(YES)──→ 直接返回 0 / nil（安全空操作）
        │
        ▼ (NO)
2. 通过 receiver->isa 获取类对象（类方法则通过类的 isa 获取元类）
        │
        ▼
3. 快速查找（汇编实现）：查询类对象的 cache_t 哈希表
        ├── 命中 ──→ 直接跳转调用 IMP
        │
        ▼ 未命中
4. 慢速查找（C 函数 lookUpImpOrForward）：
   ├── 在当前类 class_rw_t->methods 中二分/线性查找
   ├── 未找到则沿 superclass 链逐级查找父类 cache_t → methods
   └── 任意一层命中 ──→ 写入当前类 cache_t 缓存并调用 IMP
        │
        ▼ 直到 NSObject(class) -> nil 仍未找到
5. 进入三阶段消息转发补救机制
```

### 1. 方法缓存（`cache_t`）与哈希查找

由于每次方法调用都遍历继承链开销过高，每个类对象内部都维护着一块基于开放寻址哈希表的方法缓存 `cache_t`。其核心逻辑模型如下（现代 `objc4` 在 ARM64 上已将 `_buckets` 与 `_mask` 压缩进 `_bucketsAndMaybeMask` 位域中，但查找算法本质一致）：

```c
struct bucket_t {
    SEL _sel; // Key：方法选择器
    IMP _imp; // Value：方法实现指针（ARM64 下还会与 isa 异或做指针签名/编码）
};

struct cache_t {
    struct bucket_t *_buckets; // 哈希桶数组（容量为 2 的幂次）
    mask_t _mask;              // 容量 - 1，用于快速位与取模
    uint16_t _occupied;        // 当前已缓存的方法数量
};
```

**快速缓存查找逻辑：**

```c
// 1. 通过位与运算将 SEL 映射到 [0, _mask] 索引范围（比取模快得多）
mask_t index = (mask_t)((uintptr_t)selector & cache->_mask);

// 2. 线性/开放寻址探测
while (true) {
    struct bucket_t *bucket = &cache->_buckets[index];
    if (bucket->_sel == selector) {
        return bucket->_imp; // 命中缓存，直接返回 IMP
    }
    if (bucket->_sel == NULL) {
        break;               // 遇到空桶，说明缓存未命中
    }
    // 发生哈希冲突时向前/向后探测下一个槽位（ARM64 向下探测并回绕）
    index = (index == 0) ? cache->_mask : (index - 1);
}
```

当已缓存条目接近容量阈值（如 3/4 或 7/8）时，`cache_t` 会将桶数组**扩容为原来的 2 倍并清空旧缓存**（避免耗时的全量 Rehash），随后在运行中自然重新预热高频方法。

### 2. 慢速方法列表查找（`lookUpImpOrForward`）

缓存未命中后，汇编会切入 C 函数 `lookUpImpOrForward`：
- 先加锁确保类已完成 `realize` 与 `+initialize` 初始化；
- 在当前类的 `class_rw_t` 方法列表中查找（已排序列表使用二分查找，未排序使用线性扫描）；
- 若未找到，沿 `superclass` 指针向上逐级检查父类的 `cache_t` 和 `methods`；
- 一旦在当前类或某个父类中找到实现，立刻通过 `log_and_fill_cache` 把 `(SEL, IMP)` 缓存到**消息接收者所属类**的 `cache_t` 中，以便下次直接走汇编快速路径。

---

## 四、消息转发三阶段（补救机制）

如果沿着整条继承链直到根类 `NSObject` 都没有找到方法实现，Runtime 不会立刻崩溃，而是依次提供三次动态补救机会：

```plaintext
找不到 IMP
   │
   ▼ 阶段 1：动态方法解析
+resolveInstanceMethod: / +resolveClassMethod:
   │  (调用 class_addMethod 动态添加实现并重新走消息查找)
   ├── 未处理
   ▼ 阶段 2：快速消息转发（备用接收者）
-forwardingTargetForSelector:
   │  (返回一个能响应此 sel 的其他对象，开销极低)
   ├── 返回 nil
   ▼ 阶段 3：完整消息转发
-methodSignatureForSelector:  ──→ 返回 NSMethodSignature
   │
   ▼
-forwardInvocation:           ──→ 自由修改 target / selector / 参数，甚至转发给多个对象
   │
   ├── 仍未处理（方法签名为 nil 或调用 super）
   ▼
-doesNotRecognizeSelector: ──→ 抛出 unrecognized selector sent to instance 崩溃
```

### 阶段 1：动态方法解析（Dynamic Method Resolution）

适合在运行时按需为当前类动态挂载一个 C 函数实现（典型案例：Core Data 的 `@dynamic` 属性存取方法）：

```objc
void dynamicSayHello(id self, SEL _cmd) {
    NSLog(@"动态解析并执行：%@", NSStringFromSelector(_cmd));
}

+ (BOOL)resolveInstanceMethod:(SEL)sel {
    if (sel == @selector(sayHello)) {
        // "v@:" 表示返回 void，前两个隐式参数为 id self 和 SEL _cmd
        class_addMethod(self, sel, (IMP)dynamicSayHello, "v@:");
        return YES;
    }
    return [super resolveInstanceMethod:sel];
}
```

### 阶段 2：快速消息转发（Fast Forwarding）

如果当前对象不打算自己实现，可以直接把消息转交给另一个能够处理该 `SEL` 的备用对象，无需创建耗时的 `NSInvocation` 对象：

```objc
- (id)forwardingTargetForSelector:(SEL)aSelector {
    if (aSelector == @selector(sayHello)) {
        return self.backupSpeaker; // 转交给备用对象处理
    }
    return [super forwardingTargetForSelector:aSelector];
}
```

### 阶段 3：完整消息转发（Normal Forwarding）

最后一道防线。必须先在 `methodSignatureForSelector:` 中返回有效的方法签名，Runtime 才会把消息封装成 `NSInvocation` 交给 `forwardInvocation:`。这一阶段非常灵活，可以实现多目标分发、伪多重继承、代理拦截（如 `NSProxy` 破除 `NSTimer` 循环引用）或统一的防崩溃上报：

```objc
- (NSMethodSignature *)methodSignatureForSelector:(SEL)aSelector {
    if (aSelector == @selector(sayHello)) {
        return [NSMethodSignature signatureWithObjCTypes:"v@:"];
    }
    return [super methodSignatureForSelector:aSelector];
}

- (void)forwardInvocation:(NSInvocation *)anInvocation {
    if ([self.backupSpeaker respondsToSelector:anInvocation.selector]) {
        [anInvocation invokeWithTarget:self.backupSpeaker];
    } else {
        // 也可在此记录告警日志而非直接触发 crash
        [super forwardInvocation:anInvocation];
    }
}
```

---

## 五、总结与延伸阅读

1. Objective-C 方法调用的本质是 `objc_msgSend`，通过 `cache_t` 哈希缓存（汇编快路径）与 `class_rw_t` 方法列表（C 慢路径）实现兼顾动态性与高性能的派发。
2. `SEL` 负责唯一标识方法名并支持指针判等，`IMP` 指向具体函数实现。
3. 当方法未实现时，Runtime 依次通过**动态方法解析 → 快速转发 → 完整转发**提供三层扩展能力，这也是 `NSProxy`、AOP 埋点与防 `unrecognized selector` 保护的核心基础。

关于对象、类对象与元类的 `isa` / `superclass` 指针拓扑关系，可继续阅读本系列第一篇 [Objective-C 类、父类与元类底层原理](/blog/%E3%80%90OC%E3%80%91%E7%B1%BB%EF%BC%8C%E7%88%B6%E7%B1%BB%EF%BC%8C%E5%85%83%E7%B1%BB%E5%BA%95%E5%B1%82%E5%8F%8A%E6%98%93%E9%94%99%E7%82%B9/)。
