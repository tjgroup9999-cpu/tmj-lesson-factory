# TMJ Lesson Factory: máy chủ (web app + các bước máy thật)
# Ảnh gốc của Playwright đã có Node và Chromium đúng phiên bản.
FROM mcr.microsoft.com/playwright:v1.63.0-noble
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg pandoc espeak-ng && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
RUN node build-tool.js
ENV PORT=8080 FACTORY_DIR=/data NODE_ENV=production
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "server.js"]
