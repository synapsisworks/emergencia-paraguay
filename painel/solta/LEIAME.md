# Página solta do painel de emergência (N1, 16/12/2026)

`https://emergencia.synapsisworks.com/`: o painel de emergência das cheias sem o portal do El Nacional, com a marca da
Synapsis e "Ofrecido a El Nacional". O jornal embute com iframe (`?embed=1` tira o cabeçalho):

    <iframe src="https://emergencia.synapsisworks.com/?embed=1" title="Emergencia por lluvias en Paraguay"
            style="width:100%;height:90vh;border:0" loading="lazy" allow="geolocation"></iframe>

## Como roda (fora do PC)
| Peça | Onde | Plano B |
|---|---|---|
| Rodada a cada 30 min (coleta → página → publicação → prova) | GitHub Actions, `synapsisworks/emergencia-paraguay`, `publicar_painel.py` | vigia dispara de novo se a página passar de 75 min |
| Fontes (DMH, CAP, Municipalidad) | `atualizar_emergencia.py`, sem alteração | cada fonte que falha fica com o último dado bom, marcado "dato del ..." |
| Página e dado | Cloudflare Pages, projeto `emergencia-paraguay`, conta da Synapsis | Pages guarda a última versão boa; a página mostra a idade do dado |
| Mapa | R2 `mapas-base` em mapas.synapsisworks.com | sem mapa, a lista de refúgios e portos fica em «Más» |
| Vigia | Worker `vigia-painel-emergencia`, Cron Trigger 10 e 40 de cada hora | avisa no celular (ntfy) uma vez por faixa: 75 min, 6 h, fora do ar |
| Estado entre rodadas | a própria página publicada (`assets/emergencia.json`, `estado/chuva-leituras.json`) | sem ele, usa o JSON do repositório e a chuva vale "desde ayer" |

## Comandos
- Gerar a página: `py -3.12 prototipos/el-nacional/v6/solta/gerar_painel_solto.py [--local]`
- Ver no localhost: configuração `painel-solto` do `.claude/launch.json` → http://localhost:5201/ (`--local` serve o mapa do disco)
- Rodada completa sem publicar: `py -3.12 .../solta/publicar_painel.py --sem-publicar --local` (com `--fontes-fora` prova o plano B)
- Teste: `py -3.12 .../solta/testar_painel_solto.py` (teste do painel adaptado + conferências da página solta) e `node .../solta/vigia/testar_vigia.mjs`
- Montar o repositório: `py -3.12 .../solta/exportar_repositorio.py` (o protótipo continua sendo a fonte)

## Custo (16/12/2026)
O custo não cresce com o público: a página e o JSON são arquivos estáticos na Pages (pedidos e banda grátis, sem
limite), e o coletor roda 48 vezes por dia, para 1 ou para 1 milhão de leitores. Detalhe e números em
`docs/el-nacional/publicacao-do-painel-de-emergencia.md`.
