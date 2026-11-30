---
title: "UIKit 核心视图、控制器生命周期与常用控件指南"
publishedDate: 2026-04-06
updatedDate: 2026-11-30
description: "系统梳理 UIKit 界面开发基石：UIView 坐标系（frame/bounds/opaque/alpha）、UIWindow 与 UIViewController 完整生命周期、Push/Present/根控制器切换、页面通信方式，以及 UIScrollView/UITextField/NSTimer 核心避坑。"
tags: ["UIKit", "Objective-C"]
category: "UIKit 与界面开发"
---

## 一、UIKit 视图层级与 `UIView` 核心原理

在 UIKit 中，屏幕上的几乎所有可见元素（`UILabel`、`UIButton`、`UIImageView`、`UIScrollView` 等）都直接或间接继承自 `UIView`，整体层级结构如下：

```plaintext
UIWindow（应用窗口，在 SceneDelegate 中创建并绑定 UIWindowScene）
  └── UIViewController（视图控制器：管理生命周期、导航跳转与业务状态）
        └── rootView（控制器的根视图）
              └── 各类业务子视图（Subviews）
```

### 1. `frame`、`bounds` 与 `center`

| 属性 | 参考坐标系 | 作用 |
| --- | --- | --- |
| `frame` | **父视图坐标系** | 决定当前视图在父视图中的位置（`origin`）和尺寸（`size`） |
| `bounds` | **自身坐标系** | 决定自身内部绘制区域；修改 `bounds.size` 会以 `center` 为中心缩放自身，修改 `bounds.origin` 会平移**子视图**的绘制原点（这也是 `UIScrollView` 滚动的底层本质！） |
| `center` | **父视图坐标系** | 视图中心点坐标 |

### 2. `alpha`、`hidden` 与 `opaque` 常见误区

- **`alpha`（透明度）**：取值范围 **`0.0 ~ 1.0`**——**`0.0` 表示完全透明（且不再响应触摸事件），`0.5` 表示半透明，`1.0` 表示完全不透明**。
- **`hidden`**：设为 `YES` 时视图不渲染、不响应事件，但仍留在视图树中占约束位置。
- **`opaque`**：**不会**把视图变成不透明！它只是给 Core Animation 渲染合成器的一个性能提示——告诉系统“我保证自身像素完全不透明，不需要再做底层混合计算（Blending）”，从而减轻 GPU 离屏/图层混合负担。

### 3. 子视图层级管理

后调用 `addSubview:` 的视图默认显示在更上层；可通过以下方法动态调整层级：

```objc
[self.view addSubview:subview];
[subview removeFromSuperview];
[self.view bringSubviewToFront:subview];
[self.view sendSubviewToBack:subview];
[self.view insertSubview:subview atIndex:0];
[self.view insertSubview:subview aboveSubview:otherView];
```

---

## 二、`UIWindow` 与 `UIViewController` 生命周期

### 1. 在 `SceneDelegate` 中纯代码搭建根窗口

```objc
- (void)scene:(UIScene *)scene
willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)connectionOptions {
    UIWindowScene *windowScene = (UIWindowScene *)scene;
    self.window = [[UIWindow alloc] initWithWindowScene:windowScene];
    HomeViewController *rootVC = [[HomeViewController alloc] init];
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:rootVC];
    self.window.rootViewController = nav;
    [self.window makeKeyAndVisible];
}
```

### 2. `UIViewController` 完整生命周期

```plaintext
init / initWithCoder
  → loadView（创建或加载根 view）
  → viewDidLoad（视图加载完成，整个生命周期仅调用 1 次：适合搭建子视图与绑定约束）
  → viewWillAppear:（每次页面即将出现都会调用：适合刷新状态）
  → viewWillLayoutSubviews / viewDidLayoutSubviews（布局计算与尺寸变化时触发，可能多次调用）
  → viewDidAppear:（页面完全显示：适合启动动画或埋点）
  → viewWillDisappear:（页面即将离开：适合收起键盘、暂停播放）
  → viewDidDisappear:（页面完全不可见：适合释放临时资源）
  → dealloc（控制器释放：清理观察者、定时器等）
```

---

## 三、界面切换与多页面通信

### 1. 三种常见页面跳转方式

| 方式 | 核心 API | 适用场景 |
| --- | --- | --- |
| **导航栈 Push / Pop** | `pushViewController:animated:` / `popViewControllerAnimated:` | 同业务层级深入浏览（必须在 `UINavigationController` 容器内） |
| **模态 Present / Dismiss** | `presentViewController:animated:completion:` / `dismissViewControllerAnimated:completion:` | 临时独立流程（登录弹窗、照片选择、新建表单） |
| **替换根控制器** | `window.rootViewController = nextRootVC` | 登录页进入首页或退出登录，不允许用户返回旧栈 |

### 2. 正向与反向传值速查

- **正向传值（A → B）**：直接通过目标控制器的属性（或自定义 `initWithModel:` 构造函数注入）传入数据。
- **反向传值（B → A）**：
  - **Delegate 代理**：一对一规范回调，协议属性务必声明为 `weak` 防循环引用；
  - **Block 闭包**：代码紧凑，属性声明为 `copy`，回调内部注意 `__weak typeof(self) weakSelf` 防循环引用；
  - **Notification / KVO**：适合跨多层或一对多广播通信（详见 [KVO 底层原理与实践](/blog/%E3%80%90OC%E3%80%91KVO%E5%BA%95%E5%B1%82%E5%8E%9F%E7%90%86/)）。

```objc
// 典型 Block 反向传值（B 页面声明 copy Block，A 页面使用 weakSelf 防循环引用）
@interface DetailViewController : UIViewController
@property (nonatomic, copy) void (^onConfirm)(NSString *value);
@end

// A 页面跳转并接收回调
DetailViewController *detailVC = [[DetailViewController alloc] init];
__weak typeof(self) weakSelf = self;
detailVC.onConfirm = ^(NSString *value) {
    weakSelf.titleLabel.text = value;
};
[self.navigationController pushViewController:detailVC animated:YES];
```

---

## 四、高频基础控件与关键特性

### 1. `UILabel` 与 `UIButton`

- `UILabel` 多行自适应只需设置 `numberOfLines = 0` 并配合 Auto Layout 约束。
- `UIButton` 现代开发首选 `UIButtonTypeSystem`（系统点击反馈）或 `UIButtonTypeCustom`（完全自定义图/文，避免图片被自动着色；旧的 `UIButtonTypeRoundedRect` 已废弃）。常用点击事件为 `UIControlEventTouchUpInside`，控制状态涵盖 `Normal` / `Highlighted` / `Disabled` / `Selected`。

### 2. `UITextField` 与 `UITextView`

| 特性 | `UITextField` | `UITextView` |
| --- | --- | --- |
| 文本形态 | 单行表单输入（账号、密码、搜索） | 多行可滚动文本与富文本（评论、长文） |
| 占位提示 | 原生自带 `placeholder` | 无原生 placeholder，通常叠加辅助 `UILabel` 随 `textViewDidChange:` 显隐 |
| 核心输入拦截 | `textField:shouldChangeCharactersInRange:replacementString:` | `textView:shouldChangeTextInRange:replacementText:` |
| Return 键 | 提供专门的 `textFieldShouldReturn:` | 默认换行，需在代理中自行拦截 `\n` |

限制输入最大长度的标准安全写法（支持粘贴与删除）：

```objc
- (BOOL)textField:(UITextField *)textField
shouldChangeCharactersInRange:(NSRange)range
replacementString:(NSString *)string {
    NSString *newText = [textField.text stringByReplacingCharactersInRange:range withString:string];
    return newText.length <= 16;
}
```

### 3. `UIScrollView` 核心属性与滚动代理

`UIScrollView` 能否滚动完全取决于 **`contentSize` 是否大于自身可视区域 `bounds.size`**。常见关键属性：
- `contentSize`：内容画布总大小；
- `contentOffset`：当前滚动偏移量（本质即修改自身 `bounds.origin`）；
- `contentInset`：额外内容留白；
- `pagingEnabled`：按整页吸附滚动；
- `minimumZoomScale` / `maximumZoomScale` + 实现 `viewForZoomingInScrollView:`：支持双指缩放。

`UIScrollViewDelegate` 常用回调触发时机：

| 代理方法 | 触发时机 | 典型用途 |
| --- | --- | --- |
| `scrollViewDidScroll:` | 滚动中每帧高频触发 | 导航栏渐隐渐显、视差动效 |
| `scrollViewWillBeginDragging:` | 手指开始拖拽 | 暂停自动轮播定时器 |
| `scrollViewWillEndDragging:withVelocity:targetContentOffset:` | 手指即将松开 | 自定义吸附停靠位置 |
| `scrollViewDidEndDecelerating:` | 惯性减速完全停止 | 更新页码指示器、触发懒加载 |
| `scrollViewDidEndScrollingAnimation:` | 代码调用 `setContentOffset:animated:YES` 动画结束时 | 程序自动滚动结束后的状态同步（**手势拖动不会触发此方法**） |

### 4. `UISwitch`、`UISlider`、`UIProgressView`、`UIStepper` 与 `UIAlertController`

- `UISwitch` / `UISlider` / `UIStepper` / `UISegmentedControl` 均继承自 `UIControl`，统一监听 `UIControlEventValueChanged` 事件；`UISlider` 和 `UIStepper` 的 `continuous` 属性决定拖动/长按期间是连续回调还是松手后回调一次。
- `UIProgressView` 仅用于只读进度展示（范围 `0.0 ~ 1.0`），不接受拖拽交互。
- `UIAlertController` 支持 `Alert`（居中弹窗）与 `ActionSheet`（底部操作表）；每个弹窗最多只能添加一个 `UIAlertActionStyleCancel` 风格按钮。

### 5. `NSTimer` 使用避坑

在 UI 控制器中使用 `NSTimer` 时需特别警惕两点：
1. **循环引用**：`scheduledTimerWithTimeInterval:target:self:...` 会**强引用 `target`（即 `self`）**，而 RunLoop 又强引用 Timer，导致控制器退出时永远无法走 `dealloc`！iOS 10+ 优先使用 **Block 版本 API + `weakSelf`**，并在合适时机（如 `dealloc` 或 `viewWillDisappear:`）调用 `[timer invalidate]` 并置 `nil`：

```objc
__weak typeof(self) weakSelf = self;
self.timer = [NSTimer scheduledTimerWithTimeInterval:1.0 repeats:YES block:^(NSTimer * _Nonnull timer) {
    __strong typeof(weakSelf) strongSelf = weakSelf;
    if (!strongSelf) {
        [timer invalidate];
        return;
    }
    [strongSelf tick];
}];
```

2. **滚动暂停问题**：默认加入到 `NSDefaultRunLoopMode`，拖动列表时会暂停，需添加到 `NSRunLoopCommonModes`（原理详见 [iOS RunLoop 底层原理与常驻线程实践](/blog/%E3%80%90iOS%E3%80%91Runloop/)）。
