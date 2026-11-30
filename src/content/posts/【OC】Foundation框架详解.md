---
title: "Objective-C Foundation 核心类与集合体系"
series: "Objective-C 核心基础"
order: 3
publishedDate: 2026-03-19
updatedDate: 2026-11-30
description: "梳理 Objective-C Foundation 框架高频核心类：NSString/NSMutableString 字符串处理、NSDate/NSDateFormatter/NSCalendar 日期时间、NSArray/NSSet/NSOrderedSet/NSDictionary 集合体系与 hash/isEqual: 底层去重规则。"
tags: ["Objective-C", "Foundation"]
category: "Objective-C 核心"
---

## 一、字符串（`NSString` 与 `NSMutableString`）

Foundation 将字符串分为不可变（`NSString`）与可变（`NSMutableString`）两套体系。关于其底层类簇与 Tagged Pointer 存储细节，可参阅 [NSString 类簇与 Tagged Pointer 解析](/blog/%E3%80%90OC%E3%80%91NSString%E7%B1%BB%E7%B0%87/)；关于对象拷贝与 `NSCopying`，请直接参阅独立专题 [深拷贝、浅拷贝与属性内存语义详解](/blog/%E3%80%90OC%E3%80%91%E6%B7%B1%E6%8B%B7%E8%B4%9D%E4%B8%8E%E6%B5%85%E6%8B%B7%E8%B4%9D%E4%BB%A5%E5%8F%8A%E4%B8%8E%E5%B1%9E%E6%80%A7%E5%86%85%E5%AD%98%E8%AF%AD%E4%B9%89%E8%AF%A6%E8%A7%A3/)。

### 1. `NSString` 高频操作

```objc
NSString *str = @"Hello, Objective-C";

// 拼接（返回新字符串，原字符串不变）
NSString *appended = [str stringByAppendingString:@" World"];
NSString *formatted = [NSString stringWithFormat:@"%@, iOS %d", str, 18];

// 截取与范围查找（注意驼峰拼写为 substring，不是 subString）
NSString *prefix = [str substringToIndex:5];              // @"Hello"
NSString *suffix = [str substringFromIndex:7];            // @"Objective-C"
NSString *slice  = [str substringWithRange:NSMakeRange(7, 9)]; // @"Objective"
NSRange range = [str rangeOfString:@"Objective"];         // location=7, length=9

// 大小写转换与判断
NSString *upper = [str uppercaseString];
BOOL isEqual = [str isEqualToString:@"Hello, Objective-C"];
```

### 2. `NSMutableString` 原地修改

`NSMutableString` 继承自 `NSString`，所有修改均直接作用于当前堆对象，适合循环拼接以减少临时对象分配：

```objc
NSMutableString *ms = [NSMutableString stringWithString:@"Hello"];
[ms appendString:@" iOS"];
[ms insertString:@"Objective-C & " atIndex:6];
[ms replaceCharactersInRange:NSMakeRange(0, 5) withString:@"Hi"];
[ms deleteCharactersInRange:NSMakeRange(ms.length - 4, 4)];
```

---

## 二、日期与时间（`NSDate`、`NSDateFormatter`、`NSCalendar`）

### 1. `NSDate` 与时间比较

`NSDate` 表示一个与时区无关的绝对时间点（底层本质是距离参考时间的秒数 `NSTimeInterval`）：

```objc
NSDate *now = [NSDate date];
NSDate *tomorrow = [NSDate dateWithTimeIntervalSinceNow:24 * 60 * 60];
NSDate *earlier = [now earlierDate:tomorrow];
NSTimeInterval diff = [tomorrow timeIntervalSinceDate:now]; // 86400.0
```

### 2. `NSDateFormatter` 格式化与性能提示

```objc
NSDateFormatter *formatter = [[NSDateFormatter alloc] init];
formatter.locale = [NSLocale localeWithLocaleIdentifier:@"zh_CN"];
formatter.dateFormat = @"yyyy-MM-dd HH:mm:ss";

NSString *dateStr = [formatter stringFromDate:[NSDate date]];
NSDate *parsedDate = [formatter dateFromString:@"2026-11-30 20:00:00"];
```

> **工程性能提示**：`NSDateFormatter` 创建开销极大，切忌在 `UITableViewCell` 滚动刷新或高频循环中反复 `alloc/init`，应复用缓存实例（并注意多线程下 `NSDateFormatter` 的隔离或加锁）。

### 3. `NSCalendar` 与 `NSDateComponents`

需要按年、月、日、星期拆分日期或做跨月/跨闰年日期推算时，应使用 `NSCalendar` 而非硬编码 `86400` 秒：

```objc
NSCalendar *calendar = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian];
NSCalendarUnit units = NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay | NSCalendarUnitWeekday;
NSDateComponents *comp = [calendar components:units fromDate:[NSDate date]];
NSLog(@"%ld-%02ld-%02ld", (long)comp.year, (long)comp.month, (long)comp.day);
```

---

## 三、有序数组（`NSArray` 与 `NSMutableArray`）

`NSArray` 是有序的对象集合，支持下标访问与快速枚举。现代 Objective-C 推荐使用字面量与下标语法：

```objc
NSArray<NSString *> *langs = @[@"Objective-C", @"Swift", @"C", @"C++"];
NSString *first = langs.firstObject; // 空数组时安全返回 nil，比 langs[0] 更安全

// 1. 快速枚举（for-in）
for (NSString *lang in langs) {
    NSLog(@"%@", lang);
}

// 2. Block 遍历（同时拿到对象、索引，且支持 *stop = YES 提前终止）
[langs enumerateObjectsUsingBlock:^(NSString *obj, NSUInteger idx, BOOL *stop) {
    NSLog(@"[%lu] %@", (unsigned long)idx, obj);
}];

// 3. 排序（返回排好序的新数组）
NSArray<NSNumber *> *nums = @[@20, @12, @-2, @50, @19];
NSArray<NSNumber *> *sorted = [nums sortedArrayUsingComparator:^NSComparisonResult(NSNumber *a, NSNumber *b) {
    return [a compare:b];
}];
```

`NSMutableArray` 常用变更 API：`addObject:`、`insertObject:atIndex:`、`removeObjectAtIndex:`、`removeLastObject`、`removeAllObjects`、`replaceObjectAtIndex:withObject:`、`sortUsingComparator:`。注意：**切勿在 `for-in` 遍历 `NSMutableArray` 的同时增删元素**，否则会抛出 `NSGenericException`（Collection was mutated while being enumerated）。

---

## 四、无序集合与去重原理（`NSSet`、`NSMutableSet`、`NSOrderedSet`）

### 1. `NSSet` 与 `NSArray` 的核心差异

| 特性 | `NSArray` | `NSSet` | `NSOrderedSet` |
| --- | --- | --- | --- |
| 顺序 | 有序 | 无序 | 有序 |
| 元素唯一性 | 允许重复 | **不允许重复（自动去重）** | 不允许重复 |
| `containsObject:` 复杂度 | $O(n)$ 线性扫描 | **$O(1)$ 哈希查找** | $O(1)$ 哈希查找 + 索引访问 |

### 2. `NSSet` 底层判重机制（`hash` + `isEqual:`）

向 `NSSet` 添加新元素时，底层哈希表的判定流程如下：
1. 先调用对象的 `hash` 方法计算哈希值并定位槽位；
2. 若目标槽位为空，直接插入；
3. 若发生哈希碰撞（存在 `hash` 相同的已有元素），再逐一调用 `isEqual:` 比较：
   - 如果 `isEqual:` 返回 **`YES`** → 判定为**重复元素，拒绝重复添加**；
   - 如果 `isEqual:` 返回 **`NO`** → 判定为**哈希碰撞的不同对象，仍会被成功加入集合**（仅会降低查询效率）。

因此自定义类作为 `NSSet` 元素或 `NSDictionary` 的 Key 时，必须成对重写 `isEqual:` 与 `hash`：

```objc
@interface UserItem : NSObject
@property (nonatomic, copy) NSString *uid;
@property (nonatomic, copy) NSString *name;
@end

@implementation UserItem

- (BOOL)isEqual:(id)other {
    if (self == other) return YES;
    if (![other isKindOfClass:[UserItem class]]) return NO;
    UserItem *u = (UserItem *)other;
    return (self.uid == u.uid) || [self.uid isEqualToString:u.uid];
}

- (NSUInteger)hash {
    return [self.uid hash];
}

@end
```

### 3. 集合运算与 `NSOrderedSet`

`NSMutableSet` 原生支持高效的集合运算：`unionSet:`（并集）、`minusSet:`（差集）、`intersectSet:`（交集）；而 `NSOrderedSet` / `NSMutableOrderedSet` 兼顾了 `NSArray` 的索引顺序与 `NSSet` 的 $O(1)$ 去重查找能力。

---

## 五、字典（`NSDictionary` 与 `NSMutableDictionary`）

`NSDictionary` 保存无序的 `Key → Value` 映射关系。Key 必须唯一且遵循 `NSCopying`（插入时会对 Key 执行 `copy`，对 Value 执行 `strong` 强引用），Value 不能为 `nil`（如需占位可用 `[NSNull null]`）。

### 1. 常用操作速查

| 场景 | 现代推荐写法 / 方法 | 说明 |
| --- | --- | --- |
| 字面量创建 | `@{@"name": @"Zysmy", @"age": @22}` | 若 Key 或 Value 为 `nil` 会直接崩溃 |
| 下标读取 | `dict[@"name"]` | 等价于 `objectForKey:`，不存在返回 `nil` |
| 安全写入（可变） | `mutableDict[@"name"] = @"Tom"` | 传 `nil` 时等价于 `removeObjectForKey:` |
| Block 遍历 | `enumerateKeysAndObjectsUsingBlock:` | 推荐遍历方式，效率高于先取 `allKeys` 再二次查找 |
| 按 Key 排序 | `[[dict allKeys] sortedArrayUsingSelector:@selector(compare:)]` | 字典本身无序，展示时通常对 Key 排序 |
| 条件过滤 | `keysOfEntriesPassingTest:` | 返回满足条件的 Key 集合 `NSSet` |
| Plist 读写 | `writeToURL:error:` / `dictionaryWithContentsOfURL:error:` | iOS 11+ 推荐带 `NSError` 的 URL 版本 |

```objc
NSMutableDictionary<NSString *, NSNumber *> *scores = [@{
    @"Runtime": @95,
    @"GCD": @92,
    @"RunLoop": @88
} mutableCopy];

[scores enumerateKeysAndObjectsUsingBlock:^(NSString *key, NSNumber *obj, BOOL *stop) {
    NSLog(@"%@ => %@", key, obj);
}];

// 过滤分数 >= 90 的条目
NSSet<NSString *> *highScoreKeys = [scores keysOfEntriesPassingTest:^BOOL(NSString *key, NSNumber *obj, BOOL *stop) {
    return obj.integerValue >= 90;
}];
NSLog(@"高分专题：%@", highScoreKeys);
```
