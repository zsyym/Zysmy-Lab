---
title: "iOS 多线程与 GCD 深度解析"
publishedDate: 2026-07-29
updatedDate: 2026-11-30
description: "系统梳理进程与线程、线程生命周期与 QoS、互斥锁/自旋锁/os_unfair_lock 与 atomic 源码、优先级反转，以及 GCD 队列组合、死锁条件、Semaphore、Group、Barrier、Dispatch Source 与 dispatch_once。"
tags: ["多线程", "GCD", "性能优化"]
category: "并发与网络"
featured: true
---

## 一、线程与进程

### 1. 基本定义

- **进程（Process）**：系统中正在运行的一个应用程序实例。每个进程拥有独立且受保护的虚拟内存空间与系统资源。在 iOS 中通常采用单进程应用模型（每个 App 对应一个独立进程，Extension 除外）。
- **线程（Thread）**：进程内部的基本执行与 CPU 调度单元，一个进程至少包含一条线程。App 启动时默认创建**主线程（UI 线程）**，负责界面绘制与事件响应。

可以类比为“工厂与流水线”：进程相当于工厂（资源隔离），线程相当于同一工厂内的多条流水线（共享工厂的内存与 I/O 资源）。

### 2. 核心对比

| 维度 | 进程 | 线程 |
| --- | --- | --- |
| 地址空间与资源 | 独立地址空间与独立资源 | 共享所属进程的地址空间、堆内存与文件句柄；拥有独立栈空间 |
| 健壮性 | 一个进程崩溃不会波及其他进程 | 单个线程崩溃（如野指针）会导致整个进程终止 |
| 切换开销 | 切换页表与内核上下文，开销较大 | 同进程内切换寄存器与栈指针，开销小 |
| 调度单位 | 资源分配的基本单位 | 处理器（CPU）调度的基本单位 |

---

## 二、多线程原理、生命周期与 QoS

### 1. 原理与利弊

- **执行原理**：单核 CPU 同一时刻只能执行一条线程，多线程“同时执行”的本质是操作系统以极短的时间片在多条线程间快速切换；多核 CPU 则可以真正并行执行多条线程。
- **优点**：避免耗时任务（网络、磁盘 I/O、图片解码）阻塞主线程卡顿，提升多核 CPU 利用率。
- **缺点**：每条子线程默认占用约 **512KB** 栈内存（主线程约 1MB）；线程过多会带来内存压力与频繁上下文切换开销，并引入共享数据竞争、死锁等并发复杂度。

### 2. 线程生命周期

```plaintext
  alloc/init          start            CPU 调度
   [新建] ─────────→ [就绪] ◄─────────► [运行] ────→ [死亡] (执行完毕 / exit)
                       ▲                  │
                       │ 事件就绪/解锁     │ sleep / 等待锁 / I/O
                       └────── [阻塞] ◄───┘
```

- **新建**：实例化线程对象（如 `NSThread`）。
- **就绪**：调用 `start` 进入可调度线程池，等待操作系统分配时间片。
- **运行**：获得 CPU 时间片执行代码；时间片用尽会退回就绪队列。
- **阻塞**：因 `sleep`、等待互斥锁或等待信号量挂起；条件满足后回到就绪队列。
- **死亡**：任务正常返回，或内部调用 `exit` 强行终止（注意：`cancel` 只是设置取消标记，需业务代码主动检查 `isCancelled` 退出，不会直接杀掉正在运行的线程）。

### 3. 服务质量（QoS）

在现代 iOS 开发中，传统的数值优先级 `threadPriority` 已被更智能的 **Quality of Service（QoS）** 取代，在 `NSThread`、`NSOperation` 和 GCD 中通用：

| QoS 等级 | 优先级定位 | 典型场景 |
| --- | --- | --- |
| `User Interactive` | 最高 | 主线程 UI 刷新、动画、手势实时响应 |
| `User Initiated` | 高 | 用户主动触发、等待结果的异步加载 |
| `Default` | 默认 | 未显式指定时的系统默认等级 |
| `Utility` | 中低 | 进度条下载、数据计算、本地索引 |
| `Background` | 最低 | 后台同步、预加载、缓存清理 |

### 4. iOS 四种多线程方案对比

| 方案 | 语言层 | 生命周期管理 | 特点与定位 |
| --- | --- | --- | --- |
| `pthread` | C | 程序员手动管理 | 跨平台 POSIX 标准，iOS 业务层极少直接使用 |
| `NSThread` | Objective-C | 偶尔使用，半手动 | 面向对象封装，适合常驻线程或轻量测试 |
| **GCD** | C（Block） | 系统全自动管理 | 充分利用多核与系统线程池，iOS 并发首选 |
| `NSOperation` | Objective-C | 系统自动管理 | 基于 GCD 封装，支持任务依赖、取消与最大并发数控制 |

---

## 三、线程安全、锁机制与 `atomic`

当多个线程并发读写同一块共享内存时，可能因“读-改-写”交错导致数据错乱（竞态条件）。常见同步原语分为两类：

### 1. 互斥锁 vs 自旋锁

- **互斥锁（如 `pthread_mutex`、`NSLock`、`@synchronized`）**：抢锁失败的线程直接进入休眠（Blocked），不消耗 CPU，解锁后由内核唤醒；适合临界区耗时较长的场景，但存在线程上下文切换开销。
- **自旋锁（早期 `OSSpinLock`）**：抢锁失败时在原地忙等循环检测，不触发线程休眠与切换；仅适合临界区极短的操作，否则会空转浪费大量 CPU，且存在**优先级反转**风险。

### 2. 优先级反转与 `os_unfair_lock`

假设有高（H）、中（M）、低（L）三个优先级的线程：

```plaintext
1. L 获取 OSSpinLock 进入临界区
2. H 抢占 CPU 并尝试获取锁 → 自旋忙等（持续占满高优先级时间片）
3. L 因优先级低于 H（或被 M 持续抢占），迟迟分不到 CPU 释放锁 → 形成活锁/优先级反转
```

正因 `OSSpinLock` 存在不可控的优先级反转隐患，Apple 在 iOS 10 起正式废弃 `OSSpinLock`，推荐使用 **`os_unfair_lock`** 替代——它在锁竞争时会让等待线程休眠，并由内核协同处理优先级继承问题。

### 3. `atomic` 底层实现与局限

`@property` 默认是 `atomic`，在 `objc4` 的 `reallySetProperty` 中会对属性读写加槽位锁（早期源码中类型名为 `spinlock_t`，新版 `objc4` 底层已切换为 `os_unfair_lock`）：

```cpp
static inline void reallySetProperty(id self, SEL _cmd, id newValue,
                                     ptrdiff_t offset, bool atomic,
                                     bool copy, bool mutableCopy) {
    if (offset == 0) {
        object_setClass(self, newValue);
        return;
    }

    id oldValue;
    id *slot = (id *)((char *)self + offset);

    if (copy) {
        newValue = [newValue copyWithZone:nil];
    } else if (mutableCopy) {
        newValue = [newValue mutableCopyWithZone:nil];
    } else {
        if (*slot == newValue) return;
        newValue = objc_retain(newValue);
    }

    if (!atomic) {
        oldValue = *slot;
        *slot = newValue;
    } else {
        spinlock_t& slotlock = PropertyLocks[slot];
        slotlock.lock();
        oldValue = *slot;
        *slot = newValue;
        slotlock.unlock();
    }
    objc_release(oldValue);
}
```

> **关键结论**：`atomic` **仅保证单次 getter / setter 读写操作本身的原子性，并不保证整体业务数据线程安全**。例如多线程并发对一个 `atomic` 的 `NSMutableArray` 执行 `addObject:` / `removeObject:`，或者执行 `self.count = self.count + 1`（读与写分属两次调用），依然会产生竞态甚至崩溃。因此 iOS 移动端通常全部声明为 `nonatomic`，在需要线程安全的复合操作外层显式加锁或使用串行队列保护。

---

## 四、GCD 核心概念与队列组合

GCD（Grand Central Dispatch）是 Apple 基于系统线程池打造的高性能多核编程框架，核心由**任务（Block） + 队列（Queue） + 执行方式（sync/async）**组成：

- **同步（`dispatch_sync`）vs 异步（`dispatch_async`）**：决定提交任务后**是否阻塞当前线程**以及**是否具备开启新线程的能力**。
- **串行（Serial）vs 并发（Concurrent）**：决定队列内部任务的**调度顺序**（FIFO 逐个执行还是允许并发执行）。

| 队列类型 | 获取 / 创建方式 | 特性 |
| --- | --- | --- |
| 主队列（Main Queue） | `dispatch_get_main_queue()` | 全局串行队列，任务必然在主线程执行 |
| 全局并发队列（Global Queue） | `dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0)` | 系统共享并发队列，支持按 QoS 选择 |
| 自定义串行队列 | `dispatch_queue_create("com.zysmy.serial", DISPATCH_QUEUE_SERIAL)` | 串行执行，异步时系统最多分配一条工作线程 |
| 自定义并发队列 | `dispatch_queue_create("com.zysmy.concurrent", DISPATCH_QUEUE_CONCURRENT)` | 并发执行，异步时系统按需分配多条工作线程 |

### 四种基础组合总结

| 组合 | 是否阻塞当前线程 | 是否开启新线程 | 执行方式 |
| --- | --- | --- | --- |
| `sync` + 串行队列 | 是 | 否（当前线程执行） | 串行顺序执行 |
| `async` + 串行队列 | 否 | 是（开启 1 条子线程） | 串行顺序执行 |
| `sync` + 并发队列 | 是 | 否（当前线程执行） | 串行顺序执行（无并发效果） |
| `async` + 并发队列 | 否 | 是（开启多条子线程） | 并发交错执行 |

---

## 五、经典 GCD 执行顺序与死锁分析

### 1. 异步嵌套异步 + 并发队列

```objc
dispatch_queue_t queue = dispatch_queue_create("com.zysmy.concurrent", DISPATCH_QUEUE_CONCURRENT);
NSLog(@"1");
dispatch_async(queue, ^{
    NSLog(@"2");
    dispatch_async(queue, ^{
        NSLog(@"3");
    });
    NSLog(@"4");
});
NSLog(@"5");
// 常见输出顺序：1 5 2 4 3（2 与 5 之间取决于线程调度时机）
```

### 2. 异步嵌套同步 + 并发队列（正常执行）

```objc
dispatch_queue_t queue = dispatch_queue_create("com.zysmy.concurrent", DISPATCH_QUEUE_CONCURRENT);
NSLog(@"1");
dispatch_async(queue, ^{
    NSLog(@"2");
    dispatch_sync(queue, ^{
        NSLog(@"3");
    });
    NSLog(@"4");
});
NSLog(@"5");
// 常见输出顺序：1 5 2 3 4
```

解析：`dispatch_sync` 阻塞的是执行外层异步 Block 的**当前子线程**（而非主线程），要求任务 3 先完成才继续打印 4；由于 `queue` 是**并发队列**，允许任务 3 立刻执行，因此顺利打印 `2 → 3 → 4`。

### 3. 异步嵌套同步 + 串行队列（死锁崩溃）

```objc
dispatch_queue_t queue = dispatch_queue_create("com.zysmy.serial", DISPATCH_QUEUE_SERIAL);
NSLog(@"1");
dispatch_async(queue, ^{
    NSLog(@"2");
    dispatch_sync(queue, ^{
        NSLog(@"3");
    });
    NSLog(@"4");
});
NSLog(@"5");
// 输出：1 5 2 后发生死锁（libdispatch 会直接触发 EXC_BAD_INSTRUCTION 崩溃）
```

解析：外层异步 Block 正在占用串行队列 `queue` 唯一的执行槽位，内部又向**同一个串行队列**同步投递任务 3——当前子线程等待任务 3 执行完才能继续执行任务 4 并释放队列，而任务 3 必须等外层 Block 退出才能轮到自己执行，形成互相等待的**循环死锁**。

### 4. 主队列同步死锁与死锁四条件

在主线程直接调用 `dispatch_sync(dispatch_get_main_queue(), ^{ ... })` 原理完全相同：当前主线程正在执行的函数（如 `viewDidLoad`）占据着主队列，又同步向主队列追加新任务，立刻死锁。

从操作系统理论看，死锁必须同时满足四个必要条件：**互斥访问**、**持有并等待**、**不可抢占**、**循环等待**。

---

## 六、GCD 进阶 API 实战

### 1. Target Queue（`dispatch_set_target_queue`）

每个自定义队列底层都会将任务提交给一个 Target Queue。现代开发中设置优先级推荐使用 `dispatch_queue_attr_make_with_qos_class`，而 `dispatch_set_target_queue` 更核心的价值在于**把多个模块的自定义队列汇聚到同一个串行 Target Queue**，既保持模块队列隔离，又避免创建过多线程并实现全局串行化保护。

### 2. 信号量（`dispatch_semaphore`）

信号量本质是一个线程安全的资源计数器：
- `dispatch_semaphore_create(value)`：初始化资源数（`value < 0` 返回 `NULL`）。
- `dispatch_semaphore_wait(sema, timeout)`：计数减 1；若减后 `< 0` 则阻塞等待。
- `dispatch_semaphore_signal(sema)`：计数加 1；若存在等待线程则唤醒一条。

常见三大用途：
1. **充当互斥锁**：初始值为 `1`，进入临界区前 `wait`，离开时 `signal`。
2. **控制最大并发数**：例如批量下载图片时初始值为 `3`，限制同时最多 3 个下载任务执行：

```objc
dispatch_semaphore_t sema = dispatch_semaphore_create(3);
dispatch_queue_t queue = dispatch_get_global_queue(QOS_CLASS_UTILITY, 0);

for (NSInteger i = 0; i < 20; i++) {
    dispatch_async(queue, ^{
        dispatch_semaphore_wait(sema, DISPATCH_TIME_FOREVER);
        // 执行受并发上限保护的下载任务
        NSLog(@"处理任务 %ld", (long)i);
        dispatch_semaphore_signal(sema);
    });
}
```

3. **异步转同步等待**：初始值为 `0`，子线程完成回调时 `signal`，等待线程 `wait`。

> **死锁警告**：切勿在主线程对初始值为 0 的信号量执行 `dispatch_semaphore_wait(..., DISPATCH_TIME_FOREVER)`，同时又依赖主队列回调来执行 `signal`，这会导致主线程永久死锁。

### 3. `dispatch_after`

`dispatch_after` 并不是“精确在 N 秒后立刻执行”，而是**在延迟 N 秒后把任务异步提交到指定队列**，不会阻塞当前线程：

```objc
NSLog(@"1");
dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 0), dispatch_get_main_queue(), ^{
    NSLog(@"2");
});
NSLog(@"3");
// 输出顺序始终为：1 → 3 → 2
```

### 4. `dispatch_apply`

用于将无依赖的循环体并行派发到并发队列加速处理。注意 `dispatch_apply` 本身会**同步阻塞当前线程**直到所有迭代结束，因此耗时计算务必套在后台异步队列中使用：

```objc
dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    dispatch_apply(1000, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^(size_t index) {
        // 并行执行第 index 次独立计算
    });
    dispatch_async(dispatch_get_main_queue(), ^{
        // 全部完成后回到主线程刷新 UI
    });
});
```

### 5. 调度组（`dispatch_group`）

适合“多个并发接口全部返回后统一刷新页面”的场景。需严格区分两种用法：
- **`dispatch_group_async`**：适合内部是**同步逻辑**的任务；如果 Block 内又发起了异步网络请求，`dispatch_group_async` 会在请求刚发出时就误判任务结束！
- **`dispatch_group_enter` / `dispatch_group_leave`**：适合内部包含**异步回调**的任务（必须严格成对调用，否则 `notify` 永不触发或过度 `leave` 崩溃）：

```objc
dispatch_group_t group = dispatch_group_create();

dispatch_group_enter(group);
[self fetchUserProfileWithCompletion:^{
    dispatch_group_leave(group);
}];

dispatch_group_enter(group);
[self fetchHomeFeedWithCompletion:^{
    dispatch_group_leave(group);
}];

// 异步监听全部完成（不阻塞当前线程）
dispatch_group_notify(group, dispatch_get_main_queue(), ^{
    [self reloadPageUI];
});
```

### 6. 栅栏函数（`dispatch_barrier_async` / `dispatch_barrier_sync`）

经典**多读单写**并发模型：读操作并发执行，写操作使用 Barrier 独占执行——等前面所有读任务完毕后再执行写，写完后才放行后续读任务。

```plaintext
Custom Concurrent Queue
Read 1 ─────┐
Read 2 ─────┼──→ [ ===== Barrier Write (独占) ===== ] ──→ Read 3 / Read 4
```

> **强制约束**：Barrier **必须作用在自定义并发队列上**。如果误传 `dispatch_get_global_queue`，Apple 文档明确说明其会退化为普通的 `dispatch_async` / `dispatch_sync`，完全失去栅栏效果！

### 7. 事件源定时器（`dispatch_source_t`）

与依赖 RunLoop Mode 的 `NSTimer` 不同，GCD 定时器由内核底层事件源驱动，**不依赖 RunLoop、不受页面滑动 Mode 切换影响、精度更高**：

```objc
dispatch_queue_t queue = dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0);
self.timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, queue);
dispatch_source_set_timer(self.timer, DISPATCH_TIME_NOW, 2.0 * NSEC_PER_SEC, 0.1 * NSEC_PER_SEC);
dispatch_source_set_event_handler(self.timer, ^{
    NSLog(@"GCD Timer 触发");
});
// Dispatch Source 默认处于挂起状态，必须手动 resume；同时需强持有 timer 否则会被立即释放
dispatch_resume(self.timer);
```

> **队列挂起提醒**：`dispatch_suspend` 和 `dispatch_resume` 仅对**自定义队列**与 **Dispatch Source** 有效，对系统全局并发队列和主队列调用是无效操作；同时销毁处于挂起状态的 Dispatch Source 会直接崩溃，取消前需保证处于激活状态或直接调用 `dispatch_source_cancel`。

### 8. 单次执行（`dispatch_once`）

```objc
+ (instancetype)sharedManager {
    static dispatch_once_t onceToken;
    static id manager = nil;
    dispatch_once(&onceToken, ^{
        manager = [[self alloc] init];
    });
    return manager;
}
```

`dispatch_once` 并不是每次调用都加 `NSLock`，而是仅在首次执行时通过原子操作 + 同步等待保证唯一线程初始化，完成后将 `static` 的 `onceToken` 标记为已完成（`~0l`）；后续千万次调用只需极低成本的原子读取判断即可直接返回，兼顾线程安全与极致性能。
