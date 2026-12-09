# Registrar Hora Extra

App web para o colaborador registrar suas horas extras do mês e entregar um arquivo JSON ao RH, com as horas extras e noturnas calculadas pela mesma regra da folha de pagamento.

**Demo:** https://registrar-hora-extra.vercel.app

![Screenshot — Registrar Hora Extra](screenshot.png)

## O que é

Cada colaborador anota dia, entrada, saída e o que fez; o app calcula as horas extras (HE) e o adicional noturno (AN, 20h–6h) a partir do horário de trabalho dele e gera um arquivo `ano_mes_nome.json` para entregar. Tudo roda no navegador: não há backend, e os dados ficam no `localStorage`.

O não óbvio é que o cálculo não é uma conta própria: os módulos puros de regra de horas da folha de pagamento ([payroll2](https://github.com/filipesr/payroll2), regra do Paraguai) são copiados para `lib/regras/` por um script, para que o valor que o colaborador vê seja o mesmo que a folha vai pagar.

## Funcionalidades

- Registro por data com entrada, saída e descrição; eventos que atravessam a meia-noite são detectados.
- Colunas HE e AN em cada registro, somadas no resumo (registros, horas registradas, horas extras pela regra e horas noturnas).
- Registros lineares: intervalo de até 2h entre registros é pausa, de 8h ou mais é nova jornada, e entre 2h e 8h o app pergunta na própria linha.
- Configurações (engrenagem): horário de trabalho (padrão 08:00–17:00 em dias úteis e 08:00–15:00 no sábado), feriados e dias com escala diferente no período (dia 15 do mês anterior ao fim do mês atual), salvos só no navegador.
- Gráfico do período por hora (cinza = trabalhado, laranja = hora extra, azul = noturno), opcional nas configurações.
- Confirmações para dia repetido, para dia com mais de 4h extras e antes de remover registros.
- Exportação e importação de JSON.
- Interface em português e espanhol, com modal de ajuda.
- Página `/admin`: carrega um JSON entregue, permite editar as linhas, salvar e imprimir.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Framework | Next.js 15 (App Router, Turbopack no dev), React 19 |
| Linguagem | TypeScript 5 |
| UI | Tailwind CSS 3, shadcn/ui (Radix), lucide-react |
| Testes | Vitest 3 |

## Estrutura do projeto

```
app/
  page.tsx            registro do colaborador
  admin/page.tsx      revisão, edição e impressão de um JSON entregue
components/           formulário, lista, resumo, gráfico, configurações, ajuda, ui/ (shadcn)
contexts/             idioma (pt/es)
lib/
  horas.ts            monta o mês e aplica as regras ao horário do colaborador
  configuracoes.ts    horário e ajustes do mês no navegador
  regras/             cópia das regras da folha (payroll2) — não editar
utils/                cálculos auxiliares, arquivos JSON e traduções
scripts/              sync-regras.mjs
docs/superpowers/     especificação e plano da integração com as regras da folha
```

## Rodando localmente

Pré-requisitos: Node.js e pnpm.

```bash
pnpm install
pnpm dev     # http://localhost:3000
```

Não há variáveis de ambiente.

## Scripts

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | Servidor de desenvolvimento com Turbopack |
| `pnpm build` / `pnpm start` | Build e servidor de produção |
| `pnpm lint` | ESLint |
| `pnpm test` | Testes com Vitest |
| `pnpm sync-regras [caminho/do/payroll2]` | Copia as regras de horas do payroll2 para `lib/regras/` (padrão `../payroll2` ou `PAYROLL2_DIR`) |

### Regras de horas (copiadas da folha)

Os arquivos de `lib/regras/` não devem ser editados à mão. Quando a regra mudar na folha:

```bash
pnpm sync-regras   # ou: node scripts/sync-regras.mjs /caminho/do/payroll2
pnpm test
```

## Testes

Vitest cobre a montagem do mês (`lib/horas.test.ts`), a leitura e gravação das configurações (`lib/configuracoes.test.ts`) e a cópia das regras (`lib/regras/regras.test.ts`).

## Documentação

- [docs/superpowers/specs/2026-12-07-regras-da-folha-design.md](docs/superpowers/specs/2026-12-07-regras-da-folha-design.md) — design da integração com as regras da folha
- [docs/superpowers/plans/2026-12-07-regras-da-folha.md](docs/superpowers/plans/2026-12-07-regras-da-folha.md) — plano de implementação
