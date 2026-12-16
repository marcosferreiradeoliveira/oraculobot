# Templates WhatsApp do Oráculo Cultural

Status: textos aprovados por Marcos em 25/11/2026 (horário de Brasília). O botão opcional "Não quero receber" foi removido de todos os templates, a pedido dele, e não deve ser submetido. Sem link de agendamento por enquanto.

Idioma: Português (BR) `pt_BR`. Variáveis no formato da Meta: {{1}}, {{2}}.
Regras seguidas: corpo ≤ 1024 caracteres, sem variável no início ou no fim do corpo, sem variáveis seguidas, exemplo para cada variável, sem "teste"/"trial", sem promessa de aprovação.

---

## 1. oraculo_boas_vindas

- Categoria: MARKETING (convida a criar conta e usar a oferta)
- Cabeçalho: nenhum
- Corpo:

```
Oi, {{1}}! Aqui é o Oráculo Cultural 👋

A gente ajuda quem produz cultura a encontrar editais abertos que combinam com o seu projeto e a avaliar a proposta com inteligência artificial antes da inscrição.

Ao criar sua conta, você ganha 30 créditos grátis, o que dá para 6 avaliações, sem cartão.

Se tiver alguma dúvida, é só responder esta mensagem.
```

- Rodapé: `Oráculo Cultural`
- Botão (URL estática): texto `Criar minha conta` → `https://oraculocultural.com.br/comece`
- Exemplo das variáveis: {{1}} = `Ana`

---

## 2. oraculo_followup

- Categoria: MARKETING (lembrete de oferta, fora da janela de 24h)
- Cabeçalho: nenhum
- Corpo:

```
Oi, {{1}}! Tudo bem?

Passando pra lembrar que seus 30 créditos grátis no Oráculo Cultural continuam disponíveis: são 6 avaliações, sem cartão.

Você envia o projeto e recebe pontos fortes, pontos a melhorar e sugestões para deixar a proposta mais alinhada ao edital.

Quer ajuda para começar? É só responder aqui.
```

- Rodapé: `Oráculo Cultural`
- Botão (URL estática): texto `Avaliar meu projeto` → `https://oraculocultural.com.br/comece`
- Exemplo das variáveis: {{1}} = `Ana`

---

## 3. oraculo_lembrete_reuniao

- Categoria: UTILITY (lembrete de um compromisso que a pessoa marcou; sem oferta no texto)
- Cabeçalho: nenhum
- Corpo:

```
Oi, {{1}}! Lembrete da sua conversa com a equipe do Oráculo Cultural marcada para {{2}} (horário de Brasília).

O link da chamada está no convite que você recebeu por e-mail. Se precisar remarcar, é só responder esta mensagem.

Até lá!
```

- Rodapé: `Oráculo Cultural`
- Botões: nenhum
- Exemplo das variáveis: {{1}} = `Ana`, {{2}} = `27/11 às 15h`

---

## Observações

- Meta cobra por template entregue fora da janela de 24h (marketing é mais caro que utility); conferir a tabela atual de preços do Brasil antes de usar em volume.
- Se a Meta reclassificar o lembrete como marketing, não colocar oferta nele; manter só o lembrete.
- O botão "Não quero receber" foi retirado de todos os templates porque o bot ainda não trata essa resposta.
