# Esteira de deploy do ChatMundi (fork do Chatwoot)

Build da imagem em runner hospedado do GitHub, publicação no GHCR e deploy por SSH
nas VPS. Nenhum build acontece mais nas VPS.

| Branch              | Imagem                                          | Environment   | VPS                       | Deploy                |
|---------------------|-------------------------------------------------|---------------|---------------------------|-----------------------|
| `chatmundi-develop` | `ghcr.io/metamundisoft/chatwoot:dev-<sha7>`     | `development` | 76.13.81.140 (dev)        | automático            |
| `chatmundi-prod`    | `ghcr.io/metamundisoft/chatwoot:prod-<sha7>`    | `production`  | 69.62.88.179 (prod)       | após aprovação manual |

Cada build também atualiza a tag móvel `dev-latest` / `prod-latest` (só para
consulta; o deploy sempre usa a tag do commit, que é imutável).

## Arquivos

| Arquivo | Papel |
|---|---|
| `.github/workflows/chatmundi-build.yml` | push em `chatmundi-develop`/`chatmundi-prod` (ou disparo manual) → build `docker/Dockerfile` (linux/amd64, cache GHA) → push no GHCR → chama o deploy |
| `.github/workflows/chatmundi-deploy.yml` | deploy por SSH; reutilizado pelo build e disponível para disparo manual (redeploy/rollback) |
| `deploy/remote-deploy.sh` | o que roda na VPS: pull → migrations → up → healthcheck → rollback automático |
| `deploy/dev/docker-compose.yml` | compose de dev, gravado na VPS como `/opt/crmundi/chatmundi/docker-compose.ci.yml` |
| `deploy/prod/docker-compose.yml` | compose de prod, gravado na VPS como `/root/crmundi-agents/chatmundi-docker/docker-compose.ci.yml` |

Os composes versionados são cópias dos que já rodam nas VPS, trocando só `build:`
por `image: ${CHATWOOT_IMAGE}`. `container_name`, redes, volumes e portas são os
mesmos. Não contêm segredos: `env_file: .env` aponta para o `.env` que já existe
na VPS, ao lado do compose. **Qualquer mudança de infraestrutura do ChatMundi
(variável, porta, volume, rede) passa a ser feita aqui, via PR** — a esteira
sobrescreve o `docker-compose.ci.yml` da VPS a cada deploy.

O compose antigo de cada VPS (`docker-compose.yml` em dev, `docker-compose.prod.yml`
em prod) não é apagado nem alterado pela esteira, mas deixa de ser usado depois da
virada. Não rode `docker compose up` com ele: voltaria a buildar localmente.

## O que o deploy faz

Destino por ambiente (fixo no `chatmundi-deploy.yml`):

| Ambiente | Diretório | Projeto compose (`-p`) | Rails no host |
|---|---|---|---|
| development | `/opt/crmundi/chatmundi` | `chatmundi` | `127.0.0.1:3000` |
| production | `/root/crmundi-agents/chatmundi-docker` | `chatmundi-docker` | `127.0.0.1:3001` |

1. Grava `docker-compose.ci.yml` e `.chatmundi-deploy.sh` no diretório da VPS.
2. `docker compose -p <projeto> -f docker-compose.ci.yml pull chatmundi-rails chatmundi-sidekiq`
3. `... run --rm -T --no-deps chatmundi-rails bundle exec rails db:chatwoot_prepare`
   (migrations; o entrypoint do Rails não as roda). Se falhar, nada muda no ar.
4. `... up -d --no-deps chatmundi-rails chatmundi-sidekiq` (postgres/redis de dev
   não são tocados).
5. Healthcheck `curl http://127.0.0.1:<porta>/api` até responder 2xx, por até 3 min.
   - OK: grava a imagem em `<dir>/.deployed_tag`, registra em `<dir>/.deploy_history`
     e remove imagens antigas do GHCR (fica a atual e a anterior).
   - Falhou: volta rails e sidekiq para a imagem de `.deployed_tag` e o job falha.

Um deploy por ambiente por vez (`concurrency` no GitHub + `flock` na VPS).

> O rollback automático troca só a imagem. **Migrations já aplicadas não são
> revertidas.** Migrations do fork precisam ser compatíveis com a versão anterior
> do código (expandir primeiro, remover depois).

## Aprovar um deploy de produção

1. Push/merge em `chatmundi-prod` dispara o build; ao terminar, o job
   **Deploy em production** fica em *Waiting*.
2. Quem está no time `metamundisoft/aprovadores-deploy-prod` recebe a notificação.
   Em Actions → execução → **Review deployments** → marcar `production` →
   **Approve and deploy** (ou *Reject*).
3. Acompanhe o log do passo "Pull, migrations, up e healthcheck".

Para adicionar aprovador: convidar a pessoa para a org e incluí-la no time.

## Rollback manual

**Pela interface (preferível)** — redeploy de uma imagem já publicada:

1. Descubra a tag: `.deploy_history` na VPS, aba *Packages* do repositório ou o
   resumo do job de build (`dev-<sha7>` / `prod-<sha7>`).
2. Actions → **ChatMundi - deploy** → *Run workflow*:
   - *Use workflow from*: `chatmundi-develop` para development, `chatmundi-prod`
     para production (cada environment só aceita a sua branch);
   - ambiente e imagem completa, ex.: `ghcr.io/metamundisoft/chatwoot:prod-1a2b3c4`.
3. Produção pede aprovação como num deploy normal.

**Direto na VPS** (GitHub fora do ar, por exemplo):

```bash
# dev
cd /opt/crmundi/chatmundi
cat .deploy_history                 # escolha a imagem
bash .chatmundi-deploy.sh /opt/crmundi/chatmundi chatmundi ghcr.io/metamundisoft/chatwoot:dev-<sha7> 3000

# prod
cd /root/crmundi-agents/chatmundi-docker
bash .chatmundi-deploy.sh /root/crmundi-agents/chatmundi-docker chatmundi-docker ghcr.io/metamundisoft/chatwoot:prod-<sha7> 3001
```

O script roda as migrations da imagem escolhida (inofensivo numa versão antiga: não
há migration pendente) e faz o healthcheck.

## Runbook da virada (manual, uma vez por VPS, dev primeiro)

Pré-requisitos já feitos: environments `development`/`production` com os secrets
`SSH_KEY`, `SSH_HOST`, `SSH_USER`, `KNOWN_HOSTS`; chave de deploy no
`authorized_keys` das duas VPS.

### 0. Antes de mergear este PR (dev)

- Confirmar no GitHub (Settings → Actions → General) que Actions está habilitado
  no repositório e que os workflows podem usar `GITHUB_TOKEN` com `packages: write`.
- Na VPS de dev, conferir o estado e gravar a **semente do rollback** (a imagem
  buildada localmente que está no ar hoje). Precisa vir antes do merge: se o pacote
  do GHCR já nascer público, o merge faz o deploy de dev direto.

  ```bash
  cd /opt/crmundi/chatmundi
  docker compose ls                    # projeto "chatmundi" → docker-compose.yml
  docker ps --format '{{.Names}}\t{{.Image}}' | grep chatmundi
  echo 'crmundi-chatmundi:dev' > .deployed_tag
  ```

### 1. Merge e primeira imagem

1. Mergear o PR em `chatmundi-develop` → roda build + deploy de dev.
2. Se o pacote nascer **privado**, o deploy de dev falha no `pull` — esperado, nada
   muda no ar (a falha é antes das migrations e do `up`; só os arquivos
   `docker-compose.ci.yml` e `.chatmundi-deploy.sh` já terão sido gravados). Então,
   em github.com/orgs/metamundisoft/packages → `chatwoot` → *Package settings*:
   - *Change visibility* → **Public**;
   - em *Manage Actions access*, confirmar que o repositório `metamundisoft/chatwoot`
     tem acesso de escrita (normalmente já vem por causa do label
     `org.opencontainers.image.source`).
3. Conferir que o pull anônimo funciona:
   `docker pull ghcr.io/metamundisoft/chatwoot:dev-<sha7>`.
4. Se o deploy falhou no passo 2: Actions → **ChatMundi - build e deploy** →
   *Re-run failed jobs* nessa execução.

### 2. Conferir a virada de DEV (76.13.81.140)

```bash
cd /opt/crmundi/chatmundi
docker compose ls                    # "chatmundi" agora aponta p/ docker-compose.ci.yml
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}' | grep chatmundi
# rails/sidekiq com ghcr.io/metamundisoft/chatwoot:dev-<sha7>; postgres/redis intocados
curl -s http://127.0.0.1:3000/api
cat .deploy_history
```

Validar pelo navegador em https://chat-dev.crmundi.com.br (login, conversa,
envio/recebimento via Evolution, webhook para o CRMundi).

**Por que o `-p chatmundi` importa:** o projeto compose é o que liga os containers
existentes ao compose novo. Com o mesmo nome de projeto, o compose novo *substitui*
`crmundi-dev-chatmundi-rails`/`-sidekiq` e reaproveita os volumes nomeados
`chatmundi_chatmundi_postgres_data`/`..._redis_data`. Com outro nome, ele tentaria
criar containers com o mesmo `container_name` (conflito) e volumes novos (postgres
vazio). Por isso o projeto é fixo no workflow e no script.

Rollback da virada (volta ao build local antigo):

```bash
cd /opt/crmundi/chatmundi
docker compose -p chatmundi -f docker-compose.yml up -d --no-deps chatmundi-rails chatmundi-sidekiq
```

(a imagem `crmundi-chatmundi:dev` continua no disco até alguém removê-la.)

### 3. Virada de PROD (69.62.88.179) — só depois de dev estável

1. Abrir o PR `chatmundi-develop` → `chatmundi-prod` (ainda sem mergear).
   O clone em `/root/crmundi-agents/chatmundi-docker` hoje está em
   `chatmundi-develop`; depois da virada ele não é mais usado para build e pode
   ficar como está (ou ser trocado para `chatmundi-prod`, só para consulta).
2. Na VPS, antes de aprovar o primeiro deploy:

   ```bash
   cd /root/crmundi-agents/chatmundi-docker
   docker compose ls                 # projeto "chatmundi-docker" → docker-compose.prod.yml
   df -h /                           # disco em ~75%: a imagem nova tem ~3 GB
   echo 'chatmundi-docker-chatmundi-rails:latest' > .deployed_tag
   ```

   A semente de rollback é a imagem de rails buildada hoje; ela também serve para
   o sidekiq (mesmo Dockerfile, só muda o `command`).
3. O merge em `chatmundi-prod` dispara o build; aprovar o deploy (seção acima).
4. Conferir:

   ```bash
   docker compose ls                 # "chatmundi-docker" → docker-compose.ci.yml
   docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}' | grep chatmundi
   curl -s http://127.0.0.1:3001/api
   ```

   O `docker-compose.override.yml` que existe nesse diretório **não** é carregado
   (só seria com o nome padrão `docker-compose.yml`/`.yaml`), como já acontece hoje
   com o `-f docker-compose.prod.yml`.
5. Depois de alguns deploys OK, liberar disco removendo as imagens buildadas
   localmente que não forem mais a semente de rollback:
   `docker rmi chatmundi-docker-chatmundi-sidekiq:latest` (e, quando não precisar
   mais do rollback da virada, `chatmundi-docker-chatmundi-rails:latest`).

Rollback da virada em prod:

```bash
cd /root/crmundi-agents/chatmundi-docker
docker compose -p chatmundi-docker -f docker-compose.prod.yml up -d --no-deps chatmundi-rails chatmundi-sidekiq
```

## Workflows herdados do upstream

Os workflows do Chatwoot original (`publish_*_docker`, `run_foss_spec`,
`nightly_installer`, `stale`, etc.) continuam no repositório para facilitar o merge
de novas versões do upstream, mas cada job tem
`if: github.repository == 'chatwoot/chatwoot'` e não roda neste fork. Ao trazer
uma versão nova do upstream, conferir se algum workflow novo apareceu e aplicar a
mesma trava.
