FROM node:24-slim
WORKDIR /app
COPY server.mjs ./
USER node
ENTRYPOINT ["node","server.mjs"]
