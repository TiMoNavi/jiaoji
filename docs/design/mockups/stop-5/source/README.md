# 样稿怎么改、图怎么渲

- **改页面**：改 `base.css`、`app.js`，运行 `python3 source/build.py`，重新生成 `index.html`。
- **渲图标**：图标画法都在 `glass.h`。编译 `g++ -O3 -ffast-math -march=native -std=c++17 -pthread gl.cpp -o gl`，再运行 `./gl day 360 300 g/day.raw`（名字、边长、每点采样数、输出）。图放进 `g/` 后运行 `python3 smooth.py` 去颗粒，得到 PNG，裁掉空边转成 WebP 放进 `art/`。需要 Pillow 和 NumPy。
- **渲海岛场景**：在 `main.cpp` 里摆东西，物件在 `props.h`。编译后运行 `./rt scene 860 56 scene.raw`（手机）或 `./rt wide 1500 34 wide.raw`（电脑），再用 `python3 png.py scene.raw` 转成 PNG。天空是透明的，由网页渐变补上。
- `cloud.h` 是作废的立体云，不要用。形象只用首页原来的 2D 小云。
