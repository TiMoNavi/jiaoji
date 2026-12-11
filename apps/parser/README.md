# apps/parser（Python）

内网 HTTP 服务。ClamAV 通过 TCP INSTREAM 扫描文件，MarkItDown 转换 Office、HTML 和文本，pypdf 保留 PDF 页码，扫描页用 Tesseract 识别。Pillow 生成三个去除元数据的 WebP 尺寸，OpenCV 统计正面人脸数量。

- 安装 Tesseract 及 `eng`、`chi_sim` 语言包，启动带签名数据库的 ClamAV。默认扫描地址是 `127.0.0.1:3310`，可通过 `CLAMAV_HOST`、`CLAMAV_PORT` 修改。扫描服务不可用时拒绝解析。
- 从仓库根目录运行 `uv sync --project apps/parser`。设置 API 和解析器共用的 `MATERIAL_PARSER_TOKEN`，然后运行 `uv run --project apps/parser jiaoji-parser`。默认监听 `127.0.0.1:4052`，可以设置 `MATERIAL_PARSER_HOST`、`MATERIAL_PARSER_PORT`。解析端口保留在内网。
- 测试命令为 `uv run --project apps/parser python -m unittest discover -s apps/parser/tests`。
- 解析服务只返回解析结果。API 的任务处理器在写入分段和调用模型前遮蔽联系方式。
