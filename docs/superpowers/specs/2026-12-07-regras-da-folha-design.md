# Horas extras pela mesma regra da folha — design

## Intenção

Os colaboradores reclamam que o total do `registrar-hora-extra` não bate com o que a folha
(`../payroll2`) paga. Hoje o app soma a duração bruta de cada registro. A folha interpreta os
registros pela escala do dia: janela do expediente, registro fora do expediente = tudo extra,
domingo/feriado = tudo extra, adicional noturno pelo relógio (20h–6h). O app passa a calcular **com
as mesmas regras**, a partir do horário que o colaborador informa, e mostra um gráfico do mês no
mesmo padrão da planilla de asistencia.

## Decisões do usuário (conversa)

- O colaborador informa o **próprio horário**; vem preenchido com o comercial (seg–sex 08:00–17:00,
  sáb 08:00–15:00) e fica salvo no navegador.
- **Modal de configurações** (a tela principal muda pouco): o horário, os **feriados do mês** e os
  **dias com escala diferente** (evento).
- Regras **fixas do Paraguai** (adicional noturno 20h–6h; percentuais apenas informativos no resumo).
- **Copiar os módulos de regra** da folha para o app, com um script de sincronização e um teste de
  paridade (abordagem 1; pacote compartilhado rejeitado por exigir infraestrutura nova).
- **Gráfico abaixo da tabela**, orientação **A**: dias do mês em colunas, horas de cima para baixo.
  Régua de horas começa no horário de entrada informado e se estende para cobrir escalas e
  registros mais cedo/mais tarde do mês; depois da meia-noite continua na mesma coluna (25h, 26h…).
- Mesmo código visual da planilla: **cinza** = trabalhado (registrado ou jornada presumida),
  **barra laranja** = hora extra, **barra azul** = hora noturna.

## Não-objetivos

- Valores em dinheiro (o app não conhece salário).
- Regime Brasil.
- Mudar o formato do JSON exportado (a folha importa como hoje) ou a página `/admin`.
- Faltas.

## Design

### Regras (cópia da folha)

- `scripts/sync-regras.mjs` copia de `../payroll2` (ou `PAYROLL2_DIR`) para `lib/regras/`, mantendo a
  estrutura (`overtime/`, `schedule/`, `attendance/grid.ts`, `money/format.ts`,
  `domain/types.ts`) e reescrevendo os imports `@/lib/…` para caminhos relativos. Cabeçalho em cada
  arquivo: "copiado de payroll2@<commit> — não editar; rode `pnpm sync-regras`".
- **Na folha**, `lib/attendance/grid.ts` ganha `attendanceIntervals(...)`: os intervalos absolutos
  (trabalhado, presumido, extra, noturno) agrupados pelo dia em que a jornada começou — a mesma conta
  que `buildAttendanceGrid` usa (que passa a usá-la). O gráfico do app usa essa função.
- `lib/horas.ts` (app): monta o `OvertimeFile` dos registros, os planos do mês
  (`dayPlansRange` com o horário do colaborador, os dias de escala diferente e os feriados),
  `resolveEmployee` (sem decisões de pausa), `explainOvertimeFiles` (Paraguai, `overtime_only`,
  salário fictício 1 só para habilitar o cálculo) e devolve: horas extras e noturnas por dia e no
  mês, e os intervalos do gráfico.
- **Teste de paridade** (vitest, novo no app): casos fixos (dia normal, chegada antecipada, só hora
  extra após o horário, escala 07–19, sábado, domingo, Black Friday até 02h, noturno 13:30–21:00)
  com os números conhecidos da folha.

### Configurações (modal)

- Botão "Configurações" (ícone engrenagem) no cabeçalho.
- **Meu horário:** seg–sex entrada/saída; sábado entrada/saída ou "sem sábado". Padrão 08:00–17:00 e
  08:00–15:00. Guardado em `localStorage` (`overtime_schedule`).
- **Dias do mês** (mês dos registros; ou o atual sem registros): lista de dias com marcação
  **feriado** e/ou **escala diferente** (entrada/saída). Guardado por mês
  (`overtime_month_<YYYY-MM>`).
- Textos em português e espanhol (como o resto do app).

### Resumo

- Total registrado (como hoje), **Horas extras** e **Horas noturnas (20h–6h)** pela regra da folha.
- Nota: "Estimativa pela regra da folha com o seu horário e as configurações do mês; a folha usa a
  escala lançada pelo RH." + regras do Paraguai (jornada pelo horário informado; noturno 20h–6h com
  adicional de 30 %; HE 50 % diurna, 100 % noturna, domingo e feriado).
- Na tabela de registros, a coluna de horas continua mostrando a duração do registro.

### Gráfico (abaixo da tabela)

- Colunas = dias do mês (com dia da semana), linhas = horas, da hora de início da régua até a hora
  final. Cada quadrado = 1 h de 1 dia: **cinza** proporcional aos minutos (de cima para baixo),
  **barra laranja** à esquerda (hora extra) e **barra azul** à direita (noturna), cada uma com 40 %
  da largura. Domingos/feriados com cabeçalho cinza. Legenda embaixo. Rola na horizontal no celular.
- Régua: início = menor entre a entrada informada e o início mais cedo de escala/registro do mês;
  fim = maior entre a saída informada e o fim mais tarde (podendo passar de 24h).

## Deixado para quem implementa

Nomes de componentes, tamanhos, textos finos das traduções.

## Ajustes depois da primeira versão (2026-12-07)

- **Colunas HE e AN por registro** na tabela (somam o resumo); a coluna "Horas" mostra a duração do
  registro, calculada da entrada e saída.
- **Registro só de HE ou do expediente inteiro:** segue a regra da folha pelo horário de início;
  registro que começa dentro do horário conta como **atraso** (decisão do usuário).
- **Registros lineares e pausas, sem configuração:** intervalo de até 2 h entre registros = pausa
  (mesma jornada); 8 h ou mais = nova jornada; entre 2 h e 8 h o app pergunta na própria linha
  ("pausa ou nova jornada?", padrão pausa), resposta guardada no navegador (`overtime_gaps`). Só vale
  no app — na folha, o RH decide na Conferência.
- **Sem sábado + escala num sábado:** como na folha, o horário da empresa é a base e o do colaborador o
  pessoal (a escala usa as 7 h do sábado da empresa).
- **Registros em mais de um mês:** usam as configurações salvas de cada mês; registro malformado no
  navegador é ignorado.
- **Período:** do dia 15 do mês anterior ao fim do **mês atual** (um registro com data num mês
  posterior leva o período adiante). Modal e gráfico cobrem o período; cada dia é salvo no seu mês.
  O gráfico só mostra os dias do mês anterior quando há registro neles.
- **Gráfico:** hora menor na linha de baixo (o preenchimento cresce de baixo para cima), nome dos meses
  no topo; **escondido por padrão**, com a opção "Mostrar gráfico do período" no modal de
  configurações (lembrada no navegador, `overtime_show_chart`).
- **Build na Vercel:** nada lê o `localStorage` durante a renderização (`browserStorage()` devolve um
  armazenamento vazio na pré-renderização do servidor).
