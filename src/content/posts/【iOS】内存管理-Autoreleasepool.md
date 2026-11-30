---
title: "iOS 内存管理（二）：AutoreleasePool 底层原理"
series: "iOS 内存管理"
order: 2
publishedDate: 2026-10-20
updatedDate: 2026-11-30
description: "剖析 Objective-C AutoreleasePool 的编译器返回值优化（autorelease elision）、AutoreleasePoolPage 4KB 双向链表内存布局、POOL_BOUNDARY 哨兵与 RunLoop 释放时机。"
tags: ["Objective-C", "内存管理", "RunLoop"]
category: "iOS 底层原理"
---

## AutoreleasePool 概述

在 [iOS 内存管理（一）](/blog/%E3%80%90iOS%E3%80%91%E5%86%85%E5%AD%98%E7%AE%A1%E7%90%86(%E4%B8%80)/) 中我们梳理了引用计数、`NONPOINTER_ISA` 与 `SideTable` 的底层实现。在 ARC 环境下，LLVM 编译器会自动插入 `retain`、`release` 与 `autorelease` 相关调用。调用 `autorelease` 会将对象注册到当前线程的自动释放池（AutoreleasePool）中，在池子销毁（drain/pop）时统一向池内对象发送 `release` 消息，从而实现对象的**延迟释放**。

在 ARC 下不能直接调用 `[obj autorelease]`，但可以通过 `@autoreleasepool {}` 显式划定释放边界，或使用 `__autoreleasing` 修饰符将对象注册进自动释放池。

### 哪些对象会进入 AutoreleasePool？

| 情况                                           | 是否 autorelease | 说明                          |
| ---------------------------------------------- | ---------------- | ----------------------------- |
| `[[Class alloc] init]`                         | 否               | 调用者直接持有，不进入池      |
| `[Class new]`                                  | 否               | 调用者直接持有，不进入池      |
| `[array copy]` / `[array mutableCopy]`         | 否               | 调用者直接持有，不进入池      |
| `[NSString stringWithFormat:]` 等便利构造方法   | 是               | 返回非调用者直接持有的对象    |
| `[NSArray array]`、`[NSDate date]` 等类工厂方法 | 是               | 方法名不以 alloc/new/copy 开头 |
| `__autoreleasing` 修饰的对象（如 `NSError **`） | 是               | 显式注册至当前自动释放池      |

### 编译器优化（Autorelease Elision）

现代 ARC 编译器会协同 Runtime 进行返回值优化（TLS 协作），尽量避免多余的 `autorelease + retain` 配对。以下面的代码为例：

```objc
// 调用方
NSArray *arr = [self createArray];

// 被调用方
- (NSArray *)createArray {
    return [[NSArray alloc] init];
}
```

**未优化前的流程：**

```objc
// 1. createArray 内部：对象引用计数为 1
id obj = [[NSArray alloc] init];  // retainCount = 1

// 2. 返回前调用 autorelease，对象加入自动释放池
objc_autorelease(obj);            // 稍后池子 pop 时会 -1

// 3. 调用方接收返回值后，需要 retain 来持有
arr = objc_retain(obj);           // retainCount = 2

// 4. 自动释放池 drain 时执行之前的 autorelease
// retainCount = 1，对象由 arr 持有
```

**优化后的流程（`objc_autoreleaseReturnValue` + `objc_retainAutoreleasedReturnValue`）：**

```objc
// 被调用方返回前调用 objc_autoreleaseReturnValue：
// 检查调用方紧接着是否会执行 objc_retainAutoreleasedReturnValue（查看返回地址指令或 TLS 标记）
// 如果会，则直接把对象存入 TLS，跳过进入 AutoreleasePool；
// 调用方从 TLS 直接接管所有权，跳过 retain。

// 1. createArray 内部：对象引用计数为 1
id obj = [[NSArray alloc] init];  // retainCount = 1

// 2. 跳过 autorelease 与 retain，直接转移所有权
arr = obj;                        // retainCount 仍为 1
```

这种优化消除了大量无意义的入池/出池开销，使得现代 ARC 代码中真正进入 `AutoreleasePoolPage` 的对象比例显著下降。

## 底层实现

### AutoreleasePoolPage 结构

自动释放池在 `objc4` 底层并不是独立对象，而是由多个 `AutoreleasePoolPage` 节点组成的**双向链表**，每个 Page 内部按**栈**的方式存放对象指针：

```cpp
class AutoreleasePoolPage {
    magic_t const magic;                // 校验值，用于验证 page 完整性
    id *next;                           // 栈顶指针，指向下一个可存放对象的位置
    pthread_t const thread;             // 所属线程（每个线程有独立的 autoreleasepool）
    AutoreleasePoolPage * const parent; // 父节点（双向链表）
    AutoreleasePoolPage *child;         // 子节点（双向链表）
    uint32_t const depth;               // 链表深度
    uint32_t hiwat;                     // high water mark，记录最大入栈数量

    // page 剩余空间用于存储 autorelease 对象指针
    // 每个 page 大小为 4096 字节（一个虚拟内存页）
};
```

通过 `parent` 与 `child` 形成的双向链表设计使得：
- **向后扩展（`child`）**：当前 Page 存满后新建子 Page 链接到链表尾部；
- **向前释放（`parent`）**：`pop` 时从当前 `hotPage` 逆序弹出释放对象，释放空 Page 后回溯到父节点。

### 内存布局

```plaintext
AutoreleasePoolPage (4096 bytes):
┌─────────────────────────────────┐  ← page 起始地址
│  magic (16 bytes)               │
│  next                           │
│  thread                         │     成员变量区域
│  parent                         │     （共 56 字节）
│  child                          │
│  depth                          │
│  hiwat                          │
├─────────────────────────────────┤
│  POOL_BOUNDARY (nil)            │  ← 外层 @autoreleasepool 的哨兵
│  obj1 指针                       │
│  obj2 指针                       │     外层池管理的对象
│  obj3 指针                       │
├ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┤
│  POOL_BOUNDARY (nil)            │  ← 内层嵌套 @autoreleasepool 的哨兵
│  obj4 指针                       │     内层池管理的对象
│  ...                            │
│  (空闲空间)                      │  ← next 指针指向此处
└─────────────────────────────────┘
```

每个 Page 固定占用 4096 字节（一个虚拟内存页），除去 56 字节头部元数据后剩余 4040 字节，在 64 位架构下可存放 `4040 / 8 = 505` 个指针槽位。第一页因开头需放入 1 个 `POOL_BOUNDARY` 哨兵，因此最多存放 504 个对象指针，后续新建的满页则可存放 505 个对象指针。

### POOL_BOUNDARY（哨兵对象）

`POOL_BOUNDARY` 本质是 `nil` 的宏别名，用来标记每个 `@autoreleasepool {}` 作用域的边界。

编译器会将 `@autoreleasepool { ... }` 展开为一个局部 C++ 结构体 `__AtAutoreleasePool`，构造时调用 `objc_autoreleasePoolPush()`，析构时调用 `objc_autoreleasePoolPop(ctxt)`：

```cpp
#define POOL_BOUNDARY nil

// 进入 @autoreleasepool { 时调用
void *objc_autoreleasePoolPush(void) {
    return AutoreleasePoolPage::push();
}

// 离开 } 时调用
void objc_autoreleasePoolPop(void *ctxt) {
    AutoreleasePoolPage::pop(ctxt);
}
```

- **push 操作**：在当前 `hotPage` 压入一个 `POOL_BOUNDARY`，返回该哨兵存放的地址作为 `token`。
- **pop 操作**：从栈顶由后往前依次对每个对象发送 `release` 消息，直到遇到传入的 `token`（`POOL_BOUNDARY`）停止，从而完美支持多层嵌套的 `@autoreleasepool`。

### 双向链表与 hotPage

```plaintext
┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│    Page 1    │◄──►│    Page 2    │◄──►│    Page 3    │
│   (已满)      │    │   (已满)     │    │  (当前 page)  │
│              │    │              │    │   hotPage    │
└──────────────┘    └──────────────┘    └──────────────┘
                                              ↑
                                           next 指针
```

- **hotPage**：当前线程正在使用的活动 Page，保存在线程局部存储（TLS）中，新对象优先压入此处；
- 当 `hotPage` 写满时，创建新 Page 挂在 `child` 指针后并切换为新的 `hotPage`；
- `pop` 完成后，多余的空子 Page 会被清理回收（通常最多保留一个相邻的空子 Page 以防频繁抖动分配）。

### autorelease 入池核心逻辑

```cpp
id objc_autorelease(id obj) {
    return obj->autorelease();
}

// 简化的核心路径
inline id autorelease() {
    AutoreleasePoolPage *page = hotPage();
    if (page && !page->full()) {
        // 快速路径：直接添加到当前 hotPage
        return page->add(this);
    } else if (page) {
        // 当前页已满：查找或新建 child page
        return autoreleaseFullPage(this, page);
    } else {
        // 当前线程尚无 page：初始化首 page
        return autoreleaseNoPage(this);
    }
}

id *add(id obj) {
    id *ret = next;    // 记录当前位置
    *next++ = obj;     // 写入对象指针并递增栈顶
    return ret;
}
```

## 线程、RunLoop 与释放时机

### 线程隔离

每个线程都拥有自己独立的 `AutoreleasePool` 链表（通过 TLS 绑定 `hotPage`）：
- **主线程**：由主线程的 RunLoop 自动管理创建与释放；
- **手动创建的子线程（`NSThread` / `pthread`）**：如果线程函数内产生 autorelease 对象，应显式包裹 `@autoreleasepool {}`；
- **GCD 队列线程**：GCD 会在合适时机清理内部 autorelease 对象，但释放时机并不保证在每个任务结束瞬间，大内存循环场景仍应手动添加 `@autoreleasepool`。

```objc
dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    for (NSInteger i = 0; i < 10000; i++) {
        @autoreleasepool {
            // 及时释放每轮迭代产生的临时大图 / 临时字符串，压低内存峰值
            NSString *str = [NSString stringWithFormat:@"item-%ld", (long)i];
            NSData *data = [str dataUsingEncoding:NSUTF8StringEncoding];
            (void)data;
        }
    }
});
```

### 与 RunLoop 的协作时机

App 启动后，主线程 RunLoop 注册了两个与自动释放池相关的 Observer，直接通过回调调用 `objc_autoreleasePoolPush()` 与 `objc_autoreleasePoolPop()`：

```plaintext
主线程 RunLoop 单次循环：
┌────────────────────────────────────────────────────────┐
│  1. kCFRunLoopEntry          → objc_autoreleasePoolPush │  (最高优先级，保证早于其他回调)
│                                                        │
│     处理本次循环中的事件（Timer / Source / UI 绘制...）    │
│                                                        │
│  2. kCFRunLoopBeforeWaiting  → Pop 旧池 + Push 新池     │  ← autorelease 对象在此批量释放
│                                                        │
│  3. kCFRunLoopExit           → objc_autoreleasePoolPop  │  (最低优先级，保证晚于其他回调)
└────────────────────────────────────────────────────────┘
```

> **常见误区澄清**：只有真正注册进 `AutoreleasePool` 的对象才会等到 RunLoop `kCFRunLoopBeforeWaiting` 时释放。大多数通过 `alloc/init` 创建的局部强引用对象，在离开局部作用域且引用计数归零时就会被 ARC **立即释放**，并不依赖 RunLoop。

## 典型使用场景

日常业务代码通常无需手动书写 `@autoreleasepool {}`，但在以下三类场景中建议主动使用：

1. **非 UI 框架程序**：例如 macOS/iOS 命令行工具（`main()` 入口默认自带一层 `@autoreleasepool`）。
2. **循环内创建大量临时对象**：如批量图片解码、大文件逐行解析，在循环体内包裹 `@autoreleasepool` 可避免临时对象堆积到当前 RunLoop 休眠前导致 OOM（内存峰值飙升）。
3. **常驻或自定义辅助线程**：子线程未开启 RunLoop 或长时间不退出时，使用 `@autoreleasepool` 防止临时对象延迟滞留。

## 核心要点速览

- **数据结构**：以 4096 字节的 `AutoreleasePoolPage` 为节点组成双向链表，单页内部为栈结构（LIFO），第一页最多存 504 个对象指针 + 1 个哨兵，后续页最多存 505 个对象指针。
- **嵌套隔离**：借助 `POOL_BOUNDARY`（`nil`）标记边界，每次 `push` 返回哨兵地址，`pop(token)` 释放至该地址为止。
- **空池优化**：仅调用 `push` 而未添加对象时，先使用 `EMPTY_POOL_PLACEHOLDER` 占位，延迟到真正有对象入池时才分配 4KB 内存页。
- **RunLoop 联动**：主线程分别在 `kCFRunLoopEntry`（push）、`kCFRunLoopBeforeWaiting`（pop + push）和 `kCFRunLoopExit`（pop）维护释放池生命周期。
