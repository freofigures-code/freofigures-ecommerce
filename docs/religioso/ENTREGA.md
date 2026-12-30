# Freo Figures Religioso: entrega

Em 30/12/2026 a migração e a função `freo-checkout` foram aplicadas no Supabase de produção. O diagnóstico passou. Falta o deploy do site.

## Ver a prévia

```powershell
node scripts/religioso-homologacao.mjs
```

Abra http://localhost:4180/homologacao: há contas de teste, a lista de pedidos e o botão que confirma o Pix de teste. O banco fica em memória e recomeça a cada execução. Pagamento, frete, CEP e e-mail são simulados, e a página não consegue se conectar à produção.

Para ver com peças reais, aponte `CATALOGO` para um arquivo JSON com linhas públicas da tabela `products`. Nesse modo as fotos vêm da internet e o frete grátis nacional fica ativo.

## Início e dedicatória

- O início mostra ofertas, categorias, mais imagens, festas e lembranças, com as peças do catálogo.
- O selo de desconto vale para todos os tamanhos: compara o preço cheio com o tamanho mais caro. Abaixo de 5% não aparece.
- “Frete grátis para todo o Brasil” vem de `/admin/frete.html`. Só aparece se a regra ativa cobrir os 27 estados e mostra o valor mínimo quando passa de R$ 1,00.
- A dedicatória é escolhida e escrita só no pagamento. O início apenas explica. `/religioso/dedicatoria` leva ao pagamento ou, sem peça na sacola, ao início.

## Conferir

```powershell
npm test
```

```powershell
node scripts/religioso-conferencia.mjs
```

A segunda percorre a compra no Chrome em 1440, 430 e 360 px e regrava `docs/religioso/capturas` e `cartao-de-teste-10x15.pdf`.

## Publicar

1. Feito: migração `20261229120000_religious_dedication_card.sql`. Não execute de novo.
2. Feito: função `freo-checkout`, com exigência de JWT mantida.
3. Feito: segredo `MERCADOPAGO_ACCESS_TOKEN` criado no Supabase. A `freo-payment-sync` voltou a verificar pagamentos em 30/12/2026, e é essa verificação que libera a impressão do cartão.
4. Deploy do site a partir da `main`.
5. Compra de teste com e sem cartão.

Para voltar atrás, publique a versão anterior do site. A tabela pode ficar: pedidos sem cartão não a usam.

## Pendente de verificação no ambiente real

| Integração | O que falta |
| --- | --- |
| n8n `criar-pagamento` | Confirmar que usa `transaction_amount` (já com o cartão) sem recalcular pelos itens. |
| Mercado Pago | Formulário real de cartão, cartões salvos e Pix, com credenciais de teste. |
| Login | Link por e-mail, criação de conta e Google, que voltam por `freofigures.com.br/auth/callback.html`. |
| Catálogo | Fotos e nomes reais. As coleções são formadas pelo título da peça. |
| Impressora | Prova física em 10 × 15 cm, escala 100% e sem margens. |

## Diferenças em relação às telas

- O início ganhou formato de loja e a dedicatória passou para o pagamento, a pedido, em 30/12/2026.
- As opções de entrega aparecem quando a transportadora oferece mais de uma.
- Cupom e Créditos Freo, que já existem na loja, foram mantidos.
- “Embalagem para presente” e “2x de R$ 74,95” saíram: a loja não tem esses dados.
- Há um rodapé curto com dúvidas e políticas, “Entrar com Google” e “Continuar sem conta”.
- O boleto continua só no checkout da loja.
- Favoritos ficam guardados no aparelho.
- A foto conceitual de Aparecida aparece só em capas e na demonstração. As peças usam as fotos do catálogo.
- Kits religiosos continuam na página de produto atual. Avaliar uma peça também abre a página atual.

## Arquivos da loja alterados

`seo/server.mjs` e `vite.config.ts` (rotas), `src/App.tsx` (categoria Religioso abre a nova área), `public/checkout.html` (encaminha quem já confirmou o cartão), `public/admin/pedidos.html` e `public/meus-pedidos.html` (linha do cartão, só em pedidos que têm um) e a função `freo-checkout`.
