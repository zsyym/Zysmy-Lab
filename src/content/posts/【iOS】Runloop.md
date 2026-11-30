---
title: "iOS RunLoop 底层原理与常驻线程实践"
publishedDate: 2026-09-13
updatedDate: 2026-11-30
description: "结合 CoreFoundation CF-1153.18 源码剖析 RunLoop 的核心结构体、Source0/Source1 触摸事件分发链、Mode 切换与 NSTimer 失效原因、Observer 监听及常驻线程安全实现。"
tags: ["Objective-C", "RunLoop", "性能优化"]
category: "iOS 底层原理"
---

## 一、RunLoop 简介与核心作用

RunLoop（运行循环）本质上是一个围绕线程维护的事件处理循环。如果没有 RunLoop，程序在 `main()` 函数执行完毕后就会立即退出；有了 RunLoop，App 可以持续保活并响应各类事件，同时在无事件时进入内核态休眠，避免空转浪费 CPU。

RunLoop 的三大核心作用：
1. **保持程序持续运行**：App 启动时主线程会自动开启一个 RunLoop，保证主线程不会退出。
2. **统一调度各类事件**：集中处理触摸事件、定时器（`NSTimer`）、`performSelector`、GCD 主队列回调、Port 消息等。
3. **节省 CPU 资源**：有事件时由内核唤醒并执行，无事件时通过 `mach_msg` 进入休眠状态让出 CPU。

```plaintext
                          ┌──────────────────────────┐
   Input Sources          │         RunLoop          │
   ├── Port (Source1) ───→│  有事件 → 唤醒线程并处理   │
   ├── Custom (Source0) ─→│                          │
   └── performSelector ──→│  无事件 → 进入休眠省电     │
   Timer Sources ────────→│                          │
                          └──────────────────────────┘
```

- **Port（Source1）**：基于 Mach Port 的跨线程/进程通信通道，可直接唤醒休眠中的 RunLoop。
- **Custom（Source0）**：非基于 Port 的输入源，需先标记待处理再手动调用 `CFRunLoopWakeUp` 唤醒 RunLoop。
- **performSelector**：如 `performSelector:onThread:withObject:waitUntilDone:`，借助目标线程的 RunLoop 投递执行。
- **Timer**：基于时间触发的定时事件源，到达 `fireDate` 时由 RunLoop 唤醒并执行回调。

---

## 二、RunLoop 底层结构体

参考 Apple 开源的 [CoreFoundation CF-1153.18](https://github.com/apple-oss-distributions/CF/releases/tag/CF-1153.18) 源码，`__CFRunLoop` 的核心定义如下：

```c
struct __CFRunLoop {
    CFRuntimeBase _base;
    pthread_mutex_t _lock;          /* locked for accessing mode list */
    __CFPort _wakeUpPort;           // used for CFRunLoopWakeUp
    Boolean _unused;
    volatile _per_run_data *_perRunData;
    pthread_t _pthread;             // 绑定的唯一线程（线程与 RunLoop 一一对应）
    uint32_t _winthread;
    CFMutableSetRef _commonModes;     // 标记为 Common 的 Mode 名称集合
    CFMutableSetRef _commonModeItems; // 添加到 CommonModes 的 Source/Observer/Timer
    CFRunLoopModeRef _currentMode;    // 当前正在运行的 Mode
    CFMutableSetRef _modes;           // 包含的所有 CFRunLoopMode 集合
    struct _block_item *_blocks_head;
    struct _block_item *_blocks_tail;
    CFAbsoluteTime _runTime;
    CFAbsoluteTime _sleepTime;
    CFTypeRef _counterpart;
};
```

`_currentMode` 指向当前活跃的 `__CFRunLoopMode`：

```c
struct __CFRunLoopMode {
    CFRuntimeBase _base;
    pthread_mutex_t _lock;
    CFStringRef _name;
    Boolean _stopped;
    char _padding[3];
    CFMutableSetRef _sources0;      // 非基于 Port 的事件源
    CFMutableSetRef _sources1;      // 基于 Port 的系统/内核事件源
    CFMutableArrayRef _observers;   // 状态观察者
    CFMutableArrayRef _timers;      // 定时器集合
    CFMutableDictionaryRef _portToV1SourceMap;
    __CFPortSet _portSet;
    CFIndex _observerMask;
    uint64_t _timerSoftDeadline;
    uint64_t _timerHardDeadline;
};
```

### Source1、Source0、Observer 与 Timer 的分工

1. **Source1**：基于 Mach Port 的内核/跨进程事件源，可以直接主动唤醒 RunLoop。
2. **Source0**：非基于 Port 的输入源（如 UIKit 触摸事件队列处理、`performSelector:onThread:`），自身无法直接唤醒 RunLoop，必须先标记再唤醒。
3. **Observer**：监听 RunLoop 生命周期状态切换（如进入循环、即将休眠、刚被唤醒、退出循环；主线程的 `AutoreleasePool` 释放与 UI 绘制提交均依赖 Observer）。
4. **Timer**：时间驱动的触发器，到达触发时间点后由 RunLoop 唤醒并执行。

> **触摸事件的真实链路（Source1 → Source0）**：
> 当手指触摸屏幕时，硬件驱动框架 `IOKit` 会生成 `IOHIDEvent`，经由 Mach Port 发送给前台 App 进程，首先由 **Source1** 接收并唤醒 RunLoop；Source1 的回调 `__IOHIDEventSystemClientQueueCallback()` 将事件封装后投入 UIKit 队列并触发 **Source0**，最终由 Source0 执行 `_UIApplicationHandleEventQueue()` 分发给 `UIWindow` 和响应者链。因此底层入口是 Source1，应用层事件派发则在 Source0 中完成。

---

## 三、核心组件详解

### 1. `CFRunLoopModeRef` 与 Mode 切换

一个 RunLoop 包含多个 Mode，但同一时刻只能运行在其中一个 `currentMode` 下；若要切换 Mode，必须先退出当前循环再以新 Mode 重新进入。这样做可以隔离不同场景下的事件源（例如滑动列表时屏蔽部分默认模式下的后台任务）。

> **重要前提**：一个 Mode 中至少要包含一个 **Source0 / Source1 或 Timer**（仅有 Observer 不算），否则 RunLoop 会认为该 Mode 为空并直接退出。

系统默认注册的 5 个常见 Mode：

| Mode | 作用 |
| --- | --- |
| `kCFRunLoopDefaultMode` | App 默认运行模式，主线程平时处于此模式 |
| `UITrackingRunLoopMode` | 界面跟踪模式，拖动 `UIScrollView` 时切入此模式以保证滚动流畅 |
| `UIInitializationRunLoopMode` | App 启动初始化阶段的私有模式，启动完成后不再使用 |
| `GSEventReceiveRunLoopMode` | 接收系统内部图形事件的私有模式 |
| `kCFRunLoopCommonModes` | **并非独立 Mode，而是占位标签集合**，默认包含 `DefaultMode` 与 `TrackingMode` |

#### 实战：滑动 `UIScrollView` 导致 `NSTimer` 暂停

```objc
self.timer = [NSTimer timerWithTimeInterval:1.0
                                     target:self
                                   selector:@selector(timerAction:)
                                   userInfo:nil
                                    repeats:YES];
// 仅添加到 DefaultMode：滑动 ScrollView 时 RunLoop 切到 UITrackingRunLoopMode，timer 暂停
[[NSRunLoop mainRunLoop] addTimer:self.timer forMode:NSDefaultRunLoopMode];

// 解决方案：改为添加到 NSRunLoopCommonModes，滑动与静止期间均可正常触发
[[NSRunLoop mainRunLoop] addTimer:self.timer forMode:NSRunLoopCommonModes];
```

虽然同一个 `NSTimer` 对象也可以分别加入两个 Mode，但工程上更推荐使用 `NSRunLoopCommonModes` 标记——RunLoop 会自动将 `_commonModeItems` 中的事件同步映射到所有打上 Common 标签的 Mode 中。

### 2. `CFRunLoopObserverRef` 状态观测

可以通过创建 `CFRunLoopObserverRef` 直观验证滑动时的 Mode 切换过程：

```objc
CFRunLoopObserverRef observer = CFRunLoopObserverCreateWithHandler(
    kCFAllocatorDefault,
    kCFRunLoopAllActivities,
    YES,
    0,
    ^(CFRunLoopObserverRef observer, CFRunLoopActivity activity) {
        CFStringRef mode = CFRunLoopCopyCurrentMode(CFRunLoopGetMain());
        NSLog(@"Mode = %@ Activity = %lu", mode, (unsigned long)activity);
        if (mode) {
            CFRelease(mode); // Core Foundation Copy 出来的对象必须手动 CFRelease
        }
    }
);
CFRunLoopAddObserver(CFRunLoopGetMain(), observer, kCFRunLoopCommonModes);
CFRelease(observer);
```

| Activity 常量 | 十进制 | 十六进制 | 含义 |
| --- | --- | --- | --- |
| `kCFRunLoopEntry` | 1 | `0x1` | 即将进入 RunLoop |
| `kCFRunLoopBeforeTimers` | 2 | `0x2` | 即将处理 Timer |
| `kCFRunLoopBeforeSources` | 4 | `0x4` | 即将处理 Source |
| `kCFRunLoopBeforeWaiting` | 32 | `0x20` | 即将进入休眠 |
| `kCFRunLoopAfterWaiting` | 64 | `0x40` | 刚从休眠中唤醒 |
| `kCFRunLoopExit` | 128 | `0x80` | 即将退出 RunLoop |
| `kCFRunLoopAllActivities` | — | `0x0FFFFFFF` | 监听以上所有状态 |

> **Core Foundation 内存管理规则**：ARC 仅自动管理 Objective-C 对象，不接管 Core Foundation 对象。遵循 **Create Rule**——凡是函数名包含 `Create`、`Copy` 或 `Retain` 得到的 CF 对象，使用完毕必须配对调用 `CFRelease()` 释放。

---

## 四、RunLoop 执行全流程（源码精简）

```c
SInt32 CFRunLoopRunSpecific(CFRunLoopRef rl, CFStringRef modeName,
                            CFTimeInterval seconds, Boolean returnAfterSourceHandled) {
    // 1. 通知 Observer：即将进入 RunLoop
    if (currentMode->_observerMask & kCFRunLoopEntry) {
        __CFRunLoopDoObservers(rl, currentMode, kCFRunLoopEntry);
    }

    // 2. 执行核心事件循环
    int32_t result = __CFRunLoopRun(rl, currentMode, seconds, returnAfterSourceHandled, previousMode);

    // 3. 通知 Observer：即将退出 RunLoop
    if (currentMode->_observerMask & kCFRunLoopExit) {
        __CFRunLoopDoObservers(rl, currentMode, kCFRunLoopExit);
    }
    return result;
}

static int32_t __CFRunLoopRun(CFRunLoopRef rl, CFRunLoopModeRef rlm,
                              CFTimeInterval seconds, Boolean stopAfterHandle,
                              CFRunLoopModeRef previousMode) {
    int32_t retVal = 0;
    do {
        // 通知 Observer：即将处理 Timers 与 Sources
        __CFRunLoopDoObservers(rl, rlm, kCFRunLoopBeforeTimers);
        __CFRunLoopDoObservers(rl, rlm, kCFRunLoopBeforeSources);

        // 处理通过 CFRunLoopPerformBlock 加入的 Blocks
        __CFRunLoopDoBlocks(rl, rlm);

        // 处理 Source0；若处理成功则再次处理 Blocks
        if (__CFRunLoopDoSources0(rl, rlm, stopAfterHandle)) {
            __CFRunLoopDoBlocks(rl, rlm);
        }

        // 检查是否存在待处理的 Source1 / 主队列消息，若有则跳过休眠直接处理
        if (__CFRunLoopServiceMachPort(dispatchPort, &msg, sizeof(msg_buffer), &livePort, 0, &voucherState, NULL)) {
            goto handle_msg;
        }

        // 通知 Observer：即将进入休眠（主线程 AutoreleasePool 在此释放旧池并新建池）
        __CFRunLoopDoObservers(rl, rlm, kCFRunLoopBeforeWaiting);

        // 进入内核态休眠，等待 Mach Port 消息、Timer 或手动唤醒
        __CFRunLoopSetSleeping(rl);
        __CFRunLoopServiceMachPort(waitSet, &msg, sizeof(msg_buffer), &livePort, TIMEOUT_INFINITY, &voucherState, &voucherCopy);
        __CFRunLoopUnsetSleeping(rl);

        // 通知 Observer：刚从休眠中唤醒
        __CFRunLoopDoObservers(rl, rlm, kCFRunLoopAfterWaiting);

    handle_msg:
        if (/* 被 Timer 唤醒 */) {
            __CFRunLoopDoTimers(rl, rlm, mach_absolute_time());
        } else if (/* 被主线程 GCD 队列唤醒 */) {
            __CFRUNLOOP_IS_SERVICING_THE_MAIN_DISPATCH_QUEUE__(msg);
        } else {
            // 被 Source1 唤醒
            __CFRunLoopDoSource1(rl, rlm, rls, msg, msg->msgh_size, &reply);
        }

        // 执行本轮新增的 Blocks
        __CFRunLoopDoBlocks(rl, rlm);

        // 判断是否需要退出当前循环（处理完毕 / 超时 / 外部调用 CFRunLoopStop / Mode 为空）
        if (sourceHandledThisLoop && stopAfterHandle) {
            retVal = kCFRunLoopRunHandledSource;
        } else if (timeout_context->termTSR < mach_absolute_time()) {
            retVal = kCFRunLoopRunTimedOut;
        } else if (__CFRunLoopIsStopped(rl)) {
            __CFRunLoopUnsetStopped(rl);
            retVal = kCFRunLoopRunStopped;
        } else if (__CFRunLoopModeIsEmpty(rl, rlm, previousMode)) {
            retVal = kCFRunLoopRunFinished;
        }
    } while (0 == retVal);

    return retVal;
}
```

---

## 五、常驻线程的安全实现

普通子线程在任务执行完毕后会立即销毁。如果需要维护一条长期存在的后台线程（例如早期 AFNetworking 2.x 的网络回调线程、持续监听本地端口等），可以为子线程开启 RunLoop 并向其添加一个 `NSMachPort` 防止 Mode 为空退出。

> **工程避坑**：直接调用 `[runLoop run]` 会在底层死循环调用 `runMode:beforeDate:`，即使外部调用 `CFRunLoopStop()` 也**无法停止**，并且 `NSThread` 的 `initWithTarget:self` 会强持有 `self` 直到线程退出。推荐改用 **Block 初始化线程 + `shouldKeepRunning` 标志位 + `runMode:beforeDate:`** 实现可控退出：

```objc
@interface WorkerThreadManager : NSObject
@property (nonatomic, strong) NSThread *thread;
@property (nonatomic, assign, getter=isStopped) BOOL stopped;
@end

@implementation WorkerThreadManager

- (void)start {
    if (self.thread && !self.thread.isFinished) {
        return;
    }
    self.stopped = NO;
    __weak typeof(self) weakSelf = self;
    self.thread = [[NSThread alloc] initWithBlock:^{
        @autoreleasepool {
            NSRunLoop *runLoop = [NSRunLoop currentRunLoop];
            // 添加一个 Port 占位，确保 DefaultMode 非空
            [runLoop addPort:[NSMachPort port] forMode:NSDefaultRunLoopMode];

            while (weakSelf && !weakSelf.isStopped) {
                [runLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate distantFuture]];
            }
        }
    }];
    self.thread.name = @"com.zysmy.worker";
    [self.thread start];
}

- (void)executeTask:(dispatch_block_t)task {
    if (!self.thread || !task) return;
    [self performSelector:@selector(runBlock:)
                 onThread:self.thread
               withObject:[task copy]
            waitUntilDone:NO];
}

- (void)runBlock:(dispatch_block_t)task {
    task();
}

- (void)stop {
    if (!self.thread) return;
    [self performSelector:@selector(stopRunLoop)
                 onThread:self.thread
               withObject:nil
            waitUntilDone:YES];
}

- (void)stopRunLoop {
    self.stopped = YES;
    CFRunLoopStop(CFRunLoopGetCurrent());
    self.thread = nil;
}

- (void)dealloc {
    [self stop];
}

@end
```

通过 `shouldKeepRunning` 控制循环条件并在 `stop` 中触发 `CFRunLoopStop(CFRunLoopGetCurrent())`，即可在对象销毁时优雅退出常驻线程，避免线程与控制器双双泄漏。
