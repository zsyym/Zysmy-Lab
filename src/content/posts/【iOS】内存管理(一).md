---
title: "iOS 内存管理（一）：内存分区、ISA 与引用计数源码"
series: "iOS 内存管理"
order: 1
experiment: ownership
publishedDate: 2026-09-27
updatedDate: 2026-11-30
description: "系统梳理 iOS 进程五大内存分区与 ARM64 函数栈帧、Tagged Pointer、Non-pointer ISA、SideTable 弱引用/引用计数表，并结合 objc4 源码拆解 retain、release 与 dealloc 完整链路。"
tags: ["Objective-C", "Runtime", "内存管理"]
category: "iOS 底层原理"
featured: true
---

## 一、内存五大区

在 iOS/macOS 虚拟地址空间中，程序运行时的内存从高地址到低地址大致划分为五个区域：

```plaintext
高地址
┌──────────────────────────────────────────────────────────┐
│  栈区（Stack）      │ 局部变量、函数参数与返回地址（向下增长） │
│        ↓           │ 主线程 1MB / 子线程 512KB / macOS 8MB │
├────────────────────┼─────────────────────────────────────┤
│        ↑           │                                     │
│  堆区（Heap）       │ alloc / new / malloc 动态分配的对象   │
├────────────────────┼─────────────────────────────────────┤
│  全局/静态区        │ .bss（未初始化） & .data（已初始化）  │
├────────────────────┼─────────────────────────────────────┤
│  常量区（__TEXT）   │ 字符串常量等只读常量数据              │
├────────────────────┼─────────────────────────────────────┤
│  代码区（__TEXT）   │ 编译生成的机器指令                    │
└────────────────────┴─────────────────────────────────────┘
低地址
```

### 1. 栈区（Stack）

栈区由编译器与系统自动分配和释放，用于存放函数的局部变量、参数以及调用栈帧信息。栈区地址从**高地址向低地址**增长。

在 iOS 中，**每个线程拥有独立的栈空间**（主线程默认约 **1MB**，子线程默认 **512KB**，macOS 线程默认 **8MB**），因此不同线程无法直接通过彼此的栈局部变量共享数据。同时由于栈空间有限，递归层级过深或在栈上声明过大的局部数组都容易触发栈溢出（Stack Overflow）。

```objc
void A(void) {
    B();
}
void B(void) {
    C();
}
void C(void) {
}
```

调用顺序为 `A → B → C` 依次压栈，返回顺序为 `C → B → A` 依次出栈，严格遵循**后进先出（LIFO）**原则。

### 2. ARM64 函数栈帧

每个正在执行但尚未返回的函数，在线程栈上占用一块连续区域，称为**栈帧（Stack Frame）**。当调用者（Caller，如 `main`）调用被调用者（Callee，如 `func1`）时，CPU 必须保存返回地址和现场寄存器：

```plaintext
高地址
┌─────────────────────────────┐
│  main 栈帧                  │
│  ├── 参数 (argc, argv)      │
│  └── 局部变量 (i=10, j=5)   │
├─────────────────────────────┤ ← FP (x29，帧指针，保存上一个 FP)
│  func1 栈帧                 │
│  ├── 保存的 LR (返回地址)    │
│  ├── 保存的旧 FP            │
│  └── func1 局部变量         │
└─────────────────────────────┘ ← SP (栈顶指针，向低地址增长)
低地址
```

几个核心寄存器的分工：
- **PC（Program Counter）**：程序计数器，指向 CPU 当前/下一条要执行的指令地址。
- **LR（Link Register，ARM64 为 `x30`）**：保存函数调用完成后的返回地址。在多层嵌套调用中，被调用函数会先把当前 `LR` 压入栈帧保存，再发起下一层调用，返回前再从栈中恢复。
- **SP（Stack Pointer）**：始终指向当前栈顶地址。在 ARM64 栈模型中，开辟局部空间时 `SP` 向低地址移动。
- **FP（Frame Pointer，ARM64 为 `x29`）**：指向当前栈帧的固定基准位置。由于 `SP` 在函数执行期间会随寄存器保存或临时空间动态移动，通过 `FP` 偏移可以稳定定位参数与局部变量，并串起整条调用回溯链（Backtrace）。

### 3. 堆区（Heap）

堆区用于存放程序在运行时动态申请的内存（Objective-C 中的 `alloc` / `new`，C 语言中的 `malloc` / `calloc` / `realloc`），地址总体从**低地址向高地址**扩展，内部由内存分配器按需管理（并非连续，也不是 FIFO 队列）。

- **优点**：容量大、生命周期可跨函数作用域，适合动态对象。
- **缺点**：分配与回收开销高于栈区，长期反复申请释放易产生内存碎片，且需要引用计数或显式 `free` 管理生命周期。

访问堆对象时，通常是先通过栈上或对象内的指针变量读取堆地址，再间接访问堆中内存。

### 4. 全局/静态区（`.bss` & `.data`）

编译期确定布局、程序运行期间持续存在，进程退出后由操作系统统一回收：
- **`.bss` 段**：未初始化（或初始化为 0）的全局变量与 `static` 静态变量。
- **`.data` 段**：已初始化且非零的全局变量与 `static` 静态变量。

### 5. 常量区与代码区

- **常量区**：存放编译期确定的只读常量（如 `@"Hello"` 字符串字面量），程序运行期间不会释放。
- **代码区**：存放编译后的二进制机器指令，映射为只读且可执行权限。

---

## 二、内存管理与底层优化方案

移动端的自动内存管理主要有两派思路：Tracing GC（如标记-清除/分代回收）与 Apple 采用的**引用计数（Reference Counting）**。引用计数的优势在于对象计数归零即可及时回收、无需全局 STW 扫描；缺点是需要开发者规避循环引用（Retain Cycle）。

在 ARC（Automatic Reference Counting）下，LLVM 编译器会在编译期自动插入 `objc_retain`、`objc_release` 与 `objc_autorelease` 调用，并与 Runtime 的弱引用表协作管理对象生命周期。

### 1. Tagged Pointer

在 64 位架构普及后，如果为 `@10` 这样的小 `NSNumber` 在堆上分配对象，光指针变量就需要 8 字节，堆对象本身至少还要 16 字节（含 `isa` 与值），总共 24 字节且伴随 `malloc`/`free` 和引用计数开销。

**Tagged Pointer** 将类型标记（Tag）和实际数据（Payload）直接编码进 64 位指针值本身中，不再在堆上分配内存，也不参与引用计数。关于 `NSString` 的 Tagged Pointer 长度与压缩编码规则，可参见 [NSString 类簇与 Tagged Pointer 解析](/blog/%E3%80%90OC%E3%80%91NSString%E7%B1%BB%E7%B0%87/)。

看一段经典的多线程并发赋值对比实验：

```objc
// 示例 A：长字符串在堆上分配（__NSCFString），多线程并发赋值非原子属性会崩溃
dispatch_queue_t queue = dispatch_get_global_queue(0, 0);
for (int i = 0; i < 1000; i++) {
    dispatch_async(queue, ^{
        self.name = [NSString stringWithFormat:@"asdasdefafdfa"];
    });
}
```

```objc
// 示例 B：短字符串使用 Tagged Pointer（NSTaggedPointerString），不会因过早释放崩溃
dispatch_queue_t queue = dispatch_get_global_queue(0, 0);
for (int i = 0; i < 1000; i++) {
    dispatch_async(queue, ^{
        self.name = [NSString stringWithFormat:@"abc"];
    });
}
```

**为什么示例 A 崩溃而示例 B 不会？**
两段代码都会正常调用 `setName:`。区别在于：
- 示例 A 的长字符串是堆对象，`nonatomic` setter 在并发执行 `objc_retain(newValue)` 和 `objc_release(oldValue)` 时，多个线程可能对同一个旧对象重复 `release`，导致野指针 / Double Free 崩溃。
- 示例 B 的短字符串是 Tagged Pointer，虽然同样走进了 `setName:`，但 `objc_retain` / `objc_release` 源码第一行就会检测到 `isTaggedPointer()` 并直接返回，不操作 `isa` 也不释放堆内存：

```cpp
if (slowpath(isTaggedPointer())) return (id)this;
```

### 2. NONPOINTER_ISA（优化的 isa 指针）

在 64 位系统下，一个类对象地址实际并不需要占满全部 64 位，苹果于是将 `isa` 升级为联合体 `isa_t`（`NONPOINTER_ISA`），把关联对象标志、弱引用标志、析构标志与内联引用计数等信息直接压缩进 `isa` 的位域中（以下以 x86_64 架构位域为例，ARM64 下 `shiftcls` 占 33 位、`extra_rc` 占 19 位）：

```cpp
union isa_t {
    isa_t() { }
    isa_t(uintptr_t value) : bits(value) { }
    Class cls;
    uintptr_t bits;
#if defined(ISA_BITFIELD)
    struct {
        uintptr_t nonpointer        : 1;
        uintptr_t has_assoc         : 1;
        uintptr_t has_cxx_dtor      : 1;
        uintptr_t shiftcls          : 44; /* MACH_VM_MAX_ADDRESS 0x7fffffe00000 */
        uintptr_t magic             : 6;
        uintptr_t weakly_referenced : 1;
        uintptr_t deallocating      : 1;
        uintptr_t has_sidetable_rc  : 1;
        uintptr_t extra_rc          : 8;
    };
#endif
};
```

各标志位含义如下：
- **`nonpointer`**：`0` 表示纯类指针，`1` 表示启用位域优化的 `isa`。
- **`has_assoc`**：是否设置过关联对象（Associated Object）。若为 `0`，销毁时可跳过清理关联表。
- **`has_cxx_dtor`**：是否存在 C++ 或 ObjC ARC 成员变量析构函数。若为 `0`，可走更快的释放路径。
- **`shiftcls`**：存储类对象地址（x86_64 下 44 位，ARM64 下 33 位）。
- **`magic`**：调试器用于判断当前对象是否已完成初始化。
- **`weakly_referenced`**：是否曾经被 `__weak` 指针指向。若为 `0`，销毁时无需查询弱引用表。
- **`deallocating`**：标记对象是否正处于释放过程中。
- **`has_sidetable_rc`**：内联 `extra_rc` 是否已溢出并借用了 `SideTable` 存储高位引用计数。
- **`extra_rc`**：存储“引用计数减 1”的值。例如对象实际引用计数为 10 时，`extra_rc` 存 9；只有当 `extra_rc` 超过位宽上限（x86_64 为 8 位即 255，ARM64 为 19 位即 524,287）发生溢出时，才会将一半计数转存到 `SideTable` 并将 `has_sidetable_rc` 置为 1。

### 3. SideTable

全局 `SideTables()` 是一个长度为 64（真机环境，macOS/模拟器常见为 8 或 64）的哈希槽数组（`StripedMap<SideTable>`），通过对象地址哈希映射到其中一个 `SideTable`，避免全局只有一把大锁造成严重线程竞争：

```cpp
struct SideTable {
    spinlock_t slock;        // 保护当前表并发读写的锁（现代 objc4 底层基于 os_unfair_lock）
    RefcountMap refcnts;     // 散列表：存放 extra_rc 溢出后的引用计数（或纯 isa 对象的计数）
    weak_table_t weak_table; // 弱引用表：记录指向对象的所有 __weak 指针地址，销毁时批量置 nil
};
```

---

## 三、MRC、ARC 与引用计数四原则

### 1. MRC 与 ARC 的本质区别

在 MRC（Manual Reference Counting）时代，开发者需要在 setter 与 `dealloc` 中手写内存所有权交接代码：

```objc
// MRC 模式下的典型 setter 与 dealloc
@property (nonatomic, retain) NSString *name;

- (void)setName:(NSString *)name {
    if (_name != name) {
        [_name release];       // 释放旧值所有权
        _name = [name retain]; // 获取新值所有权
    }
}

- (void)dealloc {
    [_name release];
    [super dealloc];           // MRC 下必须在末尾显式调用 [super dealloc]
}
```

而在 ARC 环境下，这些 `retain` / `release` / `autorelease` 与 `[super dealloc]` 由 **LLVM 编译器**在编译期自动插入，而 `__weak` 弱引用的自动置 `nil` 与 `SideTable` 管理则由 **Objective-C Runtime** 在运行时协作完成。

### 2. 引用计数所有权四原则

1. **自己生成的对象，自己持有**：通过名称以 `alloc`、`new`、`copy`、`mutableCopy` 开头的方法生成的对象，调用者直接拥有所有权。
2. **非自己生成的对象，自己也能持有**：通过 `retain`（ARC 下赋值给 `__strong` 变量）获取所有权。
3. **不再需要自己持有的对象时释放**：通过 `release`（ARC 下强引用离开作用域或置 `nil`）放弃所有权。
4. **非自己持有的对象无法释放**：不要释放并非自己持有的对象，否则会导致过度释放（Over-release）崩溃。

---

## 四、深入 objc4 源码

### 1. `alloc` 与 `retainCount`

`alloc` 为对象分配堆空间并初始化 `isa` 时，并不会把 `extra_rc` 设为 1——新分配对象的 `extra_rc` 初始值为 `0`。之所以打印 `retainCount` 结果为 1，是因为 `rootRetainCount()` 在读取时默认加上了常量 `1`（代表对象自身被创建时的初始持有权）：

```cpp
inline uintptr_t
objc_object::rootRetainCount()
{
    if (isTaggedPointer()) return (uintptr_t)this;

    sidetable_lock();
    isa_t bits = LoadExclusive(&isa.bits);
    ClearExclusive(&isa.bits);
    if (bits.nonpointer) {
        uintptr_t rc = 1 + bits.extra_rc; // 默认 +1
        if (bits.has_sidetable_rc) {
            rc += sidetable_getExtraRC_nolock();
        }
        sidetable_unlock();
        return rc;
    }

    sidetable_unlock();
    return sidetable_retainCount();
}
```

### 2. `retain` 核心源码（`rootRetain`）

```cpp
ALWAYS_INLINE id
objc_object::rootRetain(bool tryRetain, bool handleOverflow)
{
    // 1. 如果是 Tagged Pointer，直接返回自身
    if (isTaggedPointer()) return (id)this;

    bool sideTableLocked = false;
    bool transcribeToSideTable = false;
    isa_t oldisa;
    isa_t newisa;

    do {
        transcribeToSideTable = false;
        oldisa = LoadExclusive(&isa.bits);
        newisa = oldisa;
        // 2. 如果未启用 NONPOINTER_ISA，直接走 SideTable
        if (slowpath(!newisa.nonpointer)) {
            ClearExclusive(&isa.bits);
            if (!tryRetain && sideTableLocked) sidetable_unlock();
            if (tryRetain) return sidetable_tryRetain() ? (id)this : nil;
            else return sidetable_retain();
        }
        // 3. 若处于 tryRetain 且对象正在析构，拒绝保留并返回 nil
        if (slowpath(tryRetain && newisa.deallocating)) {
            ClearExclusive(&isa.bits);
            if (!tryRetain && sideTableLocked) sidetable_unlock();
            return nil;
        }
        uintptr_t carry;
        // 4. extra_rc 执行 +1，通过 carry 检测是否溢出
        newisa.bits = addc(newisa.bits, RC_ONE, 0, &carry);
        if (slowpath(carry)) {
            if (!handleOverflow) {
                ClearExclusive(&isa.bits);
                return rootRetain_overflow(tryRetain);
            }
            // 5. 溢出时保留一半计数在 extra_rc，另一半准备转存到 SideTable
            if (!tryRetain && !sideTableLocked) sidetable_lock();
            sideTableLocked = true;
            transcribeToSideTable = true;
            newisa.extra_rc = RC_HALF;
            newisa.has_sidetable_rc = true;
        }
    } while (slowpath(!StoreExclusive(&isa.bits, oldisa.bits, newisa.bits)));

    if (slowpath(transcribeToSideTable)) {
        sidetable_addExtraRC_nolock(RC_HALF);
    }

    if (slowpath(!tryRetain && sideTableLocked)) sidetable_unlock();
    return (id)this;
}
```

### 3. `release` 核心逻辑

`release` 负责归还一份所有权：
1. 若是 Tagged Pointer，直接返回。
2. 若是非优化 `isa`，直接扣减 `SideTable` 中的引用计数。
3. 若是优化 `isa`，优先原子扣减 `extra_rc`；当 `extra_rc` 下溢（归零后再减）时检查 `has_sidetable_rc`：
   - 若为 `1`，从 `SideTable` 借回一半计数到 `extra_rc`；
   - 若为 `0`，将 `deallocating` 置为 `1` 并向对象发送 `SEL_dealloc` 消息进入销毁流程。

### 4. `dealloc` 完整销毁链路

```cpp
inline void objc_object::rootDealloc()
{
    if (isTaggedPointer()) return;

    // 快速释放条件：同时满足以下 5 点可直接 free(this)
    // 1. 优化 isa  2. 无弱引用  3. 无关联对象  4. 无 C++/ARC 成员析构  5. 无 SideTable 计数
    if (fastpath(isa.nonpointer &&
                 !isa.weakly_referenced &&
                 !isa.has_assoc &&
                 !isa.has_cxx_dtor &&
                 !isa.has_sidetable_rc))
    {
        assert(!sidetable_present());
        free(this);
    } else {
        object_dispose((id)this);
    }
}
```

当不满足快速释放条件时，调用链路为 `object_dispose` → `objc_destructInstance` → `clearDeallocating` → `free`：

```cpp
void *objc_destructInstance(id obj)
{
    if (obj) {
        bool cxx = obj->hasCxxDtor();
        bool assoc = obj->hasAssociatedObjects();
        // 1. 先执行 C++ / ARC 实例变量析构（释放成员变量所持对象）
        if (cxx) object_cxxDestruct(obj);
        // 2. 移除所有关联对象（Associated Objects）
        if (assoc) _object_remove_assocations(obj);
        // 3. 清理弱引用表与 SideTable 引用计数
        obj->clearDeallocating();
    }
    return obj;
}
```

```cpp
inline void objc_object::clearDeallocating()
{
    if (slowpath(!isa.nonpointer)) {
        // 未启用优化 isa：从 SideTable 清理弱引用与引用计数
        sidetable_clearDeallocating();
    } else if (slowpath(isa.weakly_referenced || isa.has_sidetable_rc)) {
        // 启用了优化 isa，且存在弱引用或 SideTable 辅助计数
        clearDeallocating_slow();
    }
    assert(!sidetable_present());
}

NEVER_INLINE void objc_object::clearDeallocating_slow()
{
    assert(isa.nonpointer && (isa.weakly_referenced || isa.has_sidetable_rc));
    SideTable& table = SideTables()[this];
    table.lock();
    if (isa.weakly_referenced) {
        // 遍历弱引用表，将所有指向当前对象的 __weak 指针自动置为 nil
        weak_clear_no_lock(&table.weak_table, (id)this);
    }
    if (isa.has_sidetable_rc) {
        // 擦除 SideTable 中残留的辅助引用计数
        table.refcnts.erase(this);
    }
    table.unlock();
}
```

清理完 C++ 析构、关联对象、弱引用表与 `SideTable` 后，最终由 `object_dispose` 调用 `free(obj)` 回收堆内存。

---

## 五、引用计数交互实验

下方可交互式观察 `alloc`、`retain`、`release`、`weak` 等操作下对象引用计数与生命周期的变化过程；关于延迟释放池的底层细节，可继续阅读本系列下一篇 [iOS 内存管理（二）：AutoreleasePool 底层原理](/blog/%E3%80%90iOS%E3%80%91%E5%86%85%E5%AD%98%E7%AE%A1%E7%90%86-Autoreleasepool/)。
