FROM node:24-alpine
WORKDIR /app
COPY server/accounts.ts server/app.ts server/cardPage.ts server/fileStore.ts server/main.ts server/setPassword.ts server/store.ts ./
RUN mkdir /data && chown node:node /data && chmod 700 /data
VOLUME /data
USER node
CMD ["node", "main.ts"]
