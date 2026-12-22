# NEXUS 群智中枢一体化镜像（前端构建 + Node/Express 服务）
# 构建上下文为项目根目录（见 deploy/docker-compose.yml 的 context: ..）
#
# 提示：为避免把本地数据库/聊天记录打入镜像，建议在项目根目录维护 .dockerignore，加入：
#   node_modules
#   dist
#   data
#   .git
#   *.log
FROM node:24-slim

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8787

# 先拷贝依赖清单与 npm 镜像配置，利用 Docker 层缓存
COPY package*.json .npmrc ./

# vite build 依赖 devDependencies（vite、tailwindcss 等），因此先完整安装
RUN npm ci

# 拷贝源码并构建前端产物到 dist/，随后裁剪 devDependencies 减小运行体积
COPY . .
RUN npm run build && npm prune --omit=dev

# 数据（SQLite/JSON 等）存放在 /app/data，配合卷持久化
EXPOSE 8787
VOLUME ["/app/data"]

# 与 package.json 中 server / start 脚本保持一致
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
