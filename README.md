# C3 BIO · Maquete 3D interativa

Maquete 3D interativa da planta **C3 BIO** (TCC de Engenharia Química · UFSC):
produção de propilenoglicol a partir de glicerol residual do biodiesel.
Site estático (HTML + CSS + JavaScript), feito com [three.js](https://threejs.org/) carregado via CDN (jsDelivr).

- Visual "clay" branco; só as áreas verdes têm cor em repouso.
- Clique em um setor (ou use o menu lateral) para ver cor, textura, contorno, informações e cards explicativos.
- Modo **Fluxo** mostra o caminho glicerol → processos → estoque.
- Atalhos: `↑`/`↓` navegam no menu, `Enter` seleciona, `Esc` volta à visão geral.

## Arquivos

- `index.html` · estrutura e importmap do three.js
- `style.css` · interface (vidro/"liquid glass")
- `main.js` · cena 3D, câmera, interação e UI (módulo ES)
- `data.js` · dados do projeto, setores e fluxo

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
