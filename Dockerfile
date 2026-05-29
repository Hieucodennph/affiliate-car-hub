FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
COPY server.js ./
COPY api ./api
COPY public ./public
COPY data ./data
COPY scripts ./scripts
COPY ecosystem.config.cjs ./
COPY vercel.json ./

RUN addgroup -S nodeapp && adduser -S nodeapp -G nodeapp \
  && mkdir -p /app/data /app/backups \
  && chown -R nodeapp:nodeapp /app

USER nodeapp

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
