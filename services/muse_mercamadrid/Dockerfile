FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY server.js ./
COPY lib ./lib

ENV NODE_ENV=production
ENV PORT=3100
ENV HOST=0.0.0.0

USER node

EXPOSE 3100

CMD ["node", "server.js"]
