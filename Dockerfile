FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit
COPY index.html postcss.config.cjs ./
COPY src ./src
COPY public ./public
RUN npm run build
COPY db ./db
COPY server ./server
USER node
EXPOSE 3000
CMD ["node","server/app.js"]
