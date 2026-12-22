# 材料解析服务（Docling + Tesseract OCR）。由 infra/compose.yaml 的 parser 服务构建：
#   pnpm infra --profile parser up -d --build
# 基础镜像走 mirror.gcr.io，国内网络拉 Docker Hub 不稳定。
FROM mirror.gcr.io/library/python:3.12-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-chi-sim libgl1 libglib2.0-0 \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir uv
WORKDIR /parser
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev
ENV PATH=/parser/.venv/bin:$PATH MATERIAL_PARSER_HOST=0.0.0.0 MATERIAL_PARSER_PORT=4052
EXPOSE 4052
CMD ["jiaoji-parser"]
