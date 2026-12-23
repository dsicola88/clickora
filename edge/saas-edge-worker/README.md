# clickora-saas-edge

Worker do Cloudflare for SaaS: domínio do afiliado → Cloudflare (SSL) → este Worker → API no Railway.

Proxy transparente — o mesmo conteúdo para qualquer visitante ou bot (AdsBot/Googlebot vêem a Final URL real).
O Worker acrescenta headers autenticados (`x-clickora-edge-secret`, `x-clickora-original-host`,
`x-clickora-visitor-ip`, `x-clickora-visitor-country`) porque o hop para o origin troca o Host e o IP.
O backend só confia neles quando o segredo coincide com `TRACK_EDGE_SHARED_SECRET`.

## Configuração (zona `dclickora.com`)

1. DNS: `edge` AAAA `100::` **proxied** (laranja).
2. SSL/TLS → Custom Hostnames → Fallback Origin: `edge.dclickora.com`.
3. Deploy:

   ```sh
   npm install
   npx wrangler secret put EDGE_SHARED_SECRET   # igual a TRACK_EDGE_SHARED_SECRET no Railway
   npx wrangler deploy
   ```

4. Railway (API): `CLOUDFLARE_API_TOKEN` (Zone → SSL and Certificates: Edit), `CLOUDFLARE_ZONE_ID`,
   `CLOUDFLARE_SAAS_CNAME_TARGET=edge.dclickora.com`, `TRACK_EDGE_SHARED_SECRET`.

## DNS do afiliado

- Domínio raiz: ALIAS / CNAME flattening `@` → `edge.dclickora.com` (subdomínio: CNAME).
- TXT `_cf-custom-hostname` com o valor mostrado no painel.
- TXT `_dclickora-verify` (posse na dclickora).

Saúde: `https://<domínio>/__clickora_edge/health` → `ok`.

Plano Workers gratuito: 100 000 pedidos/dia. Com mais tráfego, Workers Paid (5 USD/mês, 10 M pedidos).
