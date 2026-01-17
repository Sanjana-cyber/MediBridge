FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --only=production
RUN npm install @prisma/adapter-pg

COPY prisma ./prisma
COPY . .
RUN npx prisma generate

ENV PORT=8080
EXPOSE 8080
CMD ["node", "index.js"]
