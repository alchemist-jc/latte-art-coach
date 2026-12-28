FROM node:22-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

VOLUME ["/app/data"]
EXPOSE 3456

ENV PORT=3456
ENV HOST=0.0.0.0

CMD ["node", "server/index.mjs"]
