# HL-ACP · RP1 Motion Viewer

[打开 3D 回放](https://mkygogo.github.io/HL-ACP/) · [高台搭膝](https://mkygogo.github.io/HL-ACP/?mode=mantle_test&t=5.7) · [深度建图](https://mkygogo.github.io/HL-ACP/?mode=explore) · [综合穿越](https://mkygogo.github.io/HL-ACP/?mode=course18_natural)

浏览器按需加载 RP1 的 MuJoCo 仿真轨迹和运动学参考。每个场景的地形、目标和控制结果已固定。部分对照实验会提前终止，可以逐帧查看当时的姿态和接触力。

- 在右上方切换动作。攀爬面板可切换运动学参考与物理仿真，还可选择斜梯角度。
- 拖动旋转视角，滚轮缩放，右键平移。
- 空格播放或暂停，左右方向键逐帧移动，Home 和 End 跳转到首帧和末帧。
- 点击曲线或阶段名称定位时刻。链接参数 `t` 以秒为单位。

本地预览可在仓库内运行 `python3 -m http.server 8000 --bind 127.0.0.1`，然后访问 [本机页面](http://127.0.0.1:8000/)。

渲染使用 [Three.js](LICENSE-three.txt) 和 [Motion Viewer 的 RP1 渲染模块](LICENSE-motion-viewer.txt)。
