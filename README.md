# 冰蓝粒子圣诞树

基于 React、TypeScript、Vite、Three.js 与 React Three Fiber 的交互式 3D 圣诞树。

## 功能

- 冰蓝粒子树身、分层枝杈、螺旋彩灯与辉光效果。
- 粒子冰星沿贝塞尔曲线三次跃动，散落后爆炸成星云，再凝聚成圣诞树。
- 树顶礼盒支持悬停和点击弹性缩放；上传图片后可展开或收起粒子照片。
- 图片通过离屏 Canvas 在浏览器本地采样，再由 Three.js 粒子按原图像素颜色堆叠。
- 支持原图色 / 冰蓝配色、星座图样、星链、微光涟漪与互动效果。
- `MERRY CHRISTMAS` 和自定义祝福由粒子逐粒组成，可修改后重播开场。
- 支持鼠标拖动旋转、滚轮缩放以及移动端控制面板折叠。
- 不加载手势识别模型，不请求摄像头，不上传用户图片。

## 运行

需要 Node.js 18 或更高版本。

```bash
npm install
npm run dev
```

生产构建与预览：

```bash
npm run build
npm run preview
```

代码检查：

```bash
npm run lint
```

## 主要结构

```text
src/
  App.tsx                     场景、开场动画、圣诞树和控制面板
  components/
    GiftTopper.tsx            可点击的树顶礼盒
    PhotoParticles.tsx        图片粒子、星座及互动效果
  lib/
    imagePixels.ts            Canvas 图片像素采样
    constellations.ts         星座图样数据
    threeTextures.ts          程序化光晕纹理
```

树身粒子数量、尺寸和颜色可在 `src/App.tsx` 顶部的 `CONFIG` 中调整。

## 来源与许可说明

本项目基于 [moleculemmeng020425/christmas-tree](https://github.com/moleculemmeng020425/christmas-tree) 修改，并包含后续大量功能与视觉调整。

原仓库在克隆版本中未提供 `LICENSE` 文件，因此此处不额外声明 MIT 或其他开源许可。原项目代码及素材的权利归原作者和贡献者所有；公开发布、复制或再分发前，请自行确认已获得原作者所需授权。
