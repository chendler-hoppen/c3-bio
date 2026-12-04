# C3 BIO · Maquete 3D interativa

Maquete 3D interativa da planta **C3 BIO** (TCC de Engenharia Química · UFSC):
produção de propilenoglicol a partir de glicerol residual do biodiesel.
Site estático (HTML + CSS + JavaScript), feito com [three.js](https://threejs.org/) carregado via CDN (jsDelivr).

- Visual "clay" branco; só as áreas verdes têm cor em repouso.
- Clique em um setor (ou use o menu lateral) para ver cor, textura, contorno, informações e cards explicativos.
- Modo **Fluxo** mostra o caminho glicerol → processos → estoque e, em ciano, a adutora de **H₂ → reator** (também aparece ao selecionar H₂ ou Processos).
- **Logo C3 BIO** (`logo.png`) na fachada oeste e na cobertura do prédio ADM e nas laterais dos caminhões; fica translúcida quando outro setor está selecionado.
- **ADM · vista interior explodida**: ao selecionar o setor (ou pelo botão *Ver interior* no painel) a cobertura sobe 16 m, a fachada some e a planta interna é revelada (paredes de corte, mobiliário, rótulos dos ambientes).
- Estacionamento com ~70% das vagas ocupadas, lagoa na Área Verde 02 e ponte de tubulação de H₂ entre os setores H₂ e Processos.
- Atalhos: `↑`/`↓` navegam no menu, `Enter` seleciona, `Esc` volta à visão geral.

## Arquivos

- `index.html` · estrutura e importmap do three.js
- `style.css` · interface (vidro/"liquid glass")
- `main.js` · cena 3D, câmera, interação e UI (módulo ES)
- `data.js` · dados do projeto, setores e fluxo
- `logo.png` · logo C3 BIO (PNG transparente) — **precisa ser enviado junto** ao repositório; sem ele a maquete funciona, mas sem os decalques

## Rodar localmente

Atalho: abra `teste-local.html` com dois cliques (versão em arquivo único, precisa de internet). Para o site, use os arquivos separados.


É necessário servir os arquivos por HTTP (módulos ES não funcionam via `file://`) e ter internet para carregar three.js e a fonte Inter.

```bash
npx serve
# ou
python -m http.server 8000
```

Abra o endereço indicado (por exemplo `http://localhost:3000` ou `http://localhost:8000`).

## Publicar no GitHub Pages

1. Envie os arquivos desta pasta para um repositório no GitHub (na raiz do repositório ou em `/docs`).
2. Em **Settings → Pages**, escolha **Deploy from a branch**, selecione a branch (`main`) e a pasta (`/ (root)` ou `/docs`).
3. Aguarde a publicação; o site ficará em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

Todos os caminhos são relativos, então funciona em subpastas sem ajustes.


> `teste-local.html` não precisa ir para o GitHub — é só para visualizar no computador.
