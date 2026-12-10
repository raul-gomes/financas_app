# Placo em casa (instância da família)

O Placo que você e sua esposa usam no dia a dia roda no seu PC, numa **pasta separada** do código que
você desenvolve, travada numa versão (tag). Nada do que muda no desenvolvimento afeta esta instância
até você atualizar de propósito.

| | Desenvolvimento | Casa |
| --- | --- | --- |
| Pasta | `~/HD_Repos/financas_app` | `~/apps/placo-casa` (clone independente, numa tag) |
| Endereço | http://127.0.0.1:8087 | **http://192.168.1.65:8090** (qualquer aparelho no Wi-Fi de casa) |
| Banco | `financas-db` | `placo-casa-db` (volume `placo-casa_placo-casa-db`) |
| Login (Supabase local) | projeto `financas_app`, porta 64321 | projeto `placo_casa`, porta 65321 |
| Configuração | `.env` do repositório | `~/.config/placo-casa/env` (fora do repositório, modo 600, senha do banco aleatória) |
| `/projeto` | para/sobe este stack | **nunca toca** (fica fora de `~/HD_Repos`) |

O Supabase serve **só para o login**; todos os dados financeiros ficam no Postgres `placo-casa-db`.
A Pluggy fica desligada.

## Como funciona no dia a dia

- **Liga sozinho**: o Docker sobe no boot e todos os containers da instância têm `restart: unless-stopped`.
  Desligar o PC normalmente não estraga nada; ao ligar, em ~1 minuto o app volta.
- **Backup**: todo dia às 21:00 e 5 minutos depois de ligar o PC, em `/mnt/data/backups/placo`
  (outro disco), mantendo os 30 mais recentes. Log em `~/.config/placo-casa/backup.log`.
- **Firewall**: as portas 8090 (app) e 65321 (login) estão liberadas só para a rede `192.168.1.0/24`.
- **IP fixo**: o endereço usa o IP do PC (192.168.1.65). Se um dia mudar, rode `scripts/placo-casa.sh init`
  de novo com o novo IP (apague antes `~/.config/placo-casa/env`, guardando a senha do banco) e `up`.

## Primeiro acesso de vocês dois

1. No celular ou notebook (no Wi-Fi de casa), abra **http://192.168.1.65:8090** e use **Criar conta**
   (não há confirmação por e-mail nesta instância).
2. Depois do primeiro login de cada um, dê o papel de admin (libera metas, compras, recorrentes, extrato
   e investimentos): `scripts/placo-casa.sh admin <email>`.
3. No celular, use "Adicionar à tela inicial" para abrir como app.

## Comandos (rodar em `~/apps/placo-casa`)

| Comando | Para quê |
| --- | --- |
| `scripts/placo-casa.sh status` | Containers e endereço, com a versão em uso. |
| `scripts/placo-casa.sh up` | Sobe tudo (Supabase de casa, build, migrations) e faz um backup. |
| `scripts/placo-casa.sh down` | Para tudo (os dados ficam). Depois de um `down`, só volta com `up`. |
| `scripts/placo-casa.sh backup` | Backup na hora. |
| `scripts/placo-casa.sh admin <email>` | Torna admin uma conta que já entrou uma vez. |
| `scripts/placo-casa.sh relink <email>` | Depois de perder o Supabase de casa: deixa a conta nova (mesmo e-mail) assumir os dados antigos. |
| `scripts/placo-casa.sh update v1.0.1` | Backup, troca para a versão (tag) e sobe de novo. A pasta não pode ter mudanças locais. |
| `scripts/placo-casa.sh install-cron` | (Re)agenda os backups no crontab do usuário. |
| `DB_CONTAINER=placo-casa-db scripts/restore-db.sh <arquivo.dump>` | Restaura um backup (destrutivo; pede confirmação). |

## Atualizar para uma versão nova

1. No desenvolvimento: release pela git flow (`release/x.y.z` → `main`, tag `vx.y.z`).
2. Em `~/apps/placo-casa`: `scripts/placo-casa.sh update vx.y.z`. O backup é feito antes; as migrations
   rodam sozinhas ao subir a API.

## Instalar do zero (outro PC, ou se apagar a pasta)

```bash
git clone --branch v1.0.0 https://github.com/raul-gomes/financas_app.git ~/apps/placo-casa
cd ~/apps/placo-casa
scripts/placo-casa.sh init        # cria ~/.config/placo-casa/env (IP detectado; HOST_IP=... para forçar)
scripts/placo-casa.sh up
scripts/placo-casa.sh install-cron
sudo ufw allow from 192.168.1.0/24 to any port 8090,65321 proto tcp
```

Os dados de uma instância antiga voltam com `restore-db.sh` a partir de um backup. As contas de login
ficam no Supabase de casa (volume `supabase_db_placo_casa`). Se ele for perdido, cada um cria a conta de
novo com o mesmo e-mail e, antes do primeiro login, rode `scripts/placo-casa.sh relink <email>`: sem isso o
app recusa o e-mail, que continua preso à conta antiga.
