FROM node:24-alpine
WORKDIR /app
COPY dev-server.js ./
COPY lib/ ./lib/
COPY public/ ./public/
COPY private/ ./private/
USER node
EXPOSE 8080
# Pass the real flag when starting the container: -e FLAG=...
CMD ["node", "dev-server.js"]
