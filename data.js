// =============================================================
// C3 BIO — Dados da maquete
// Coordenadas em metros, origem no canto NOROESTE do terreno.
// x → leste (0–170), z → sul (0–120). Fonte: TCC.pdf (pranchas 01–08)
// =============================================================

export const PROJECT = {
  company: "C3 BIO",
  title: "Produção de Propilenoglicol a partir de Glicerol residual do Biodiesel",
  course: "TCC · Engenharia Química · UFSC",
  dept: "Centro Tecnológico — Depto. de Engenharia Química e de Alimentos",
  authors: [
    "Augusto Santini Baratto",
    "Beatriz Pasqualotto Eickhoff",
    "Nicolas Marino de Farias",
    "Victor da Silveira",
  ],
  advisor: "Prof. Dr. Agenor de Noni Júnior",
  site: { w: 170, d: 120, area: 20400 },
  date: "07/12/2026",
};

// Fluxo principal de massa (usado para desenhar a linha animada de processo)
export const FLOW = ["glicerol", "processos", "estoque"];

export const SECTORS = [
  {
    id: "adm",
    n: "01",
    name: "Administração e Laboratórios",
    short: "ADM & LAB",
    color: "#B9A6D9",
    area: 335,
    pct: 2.0,
    rect: { x: 46, z: 92, w: 25, d: 21 },
    height: 5,
    kind: "building",
    // Planta interna (prancha 02). Coordenadas locais em metros:
    // x 0→25 (oeste→leste), z 0→21 (norte→sul). Bloco norte 20×11, bloco sul 25×10.
    // Entrada de pedestres pela fachada oeste (recepção), vinda do estacionamento.
    footprint: [
      { x: 0, z: 0, w: 20, d: 11 },
      { x: 0, z: 11, w: 25, d: 10 },
    ],
    rooms: [
      { id: "refeitorio", name: "Refeitório", x: 0, z: 0, w: 10.5, d: 4.8, furniture: "dining" },
      { id: "vestiario", name: "Vestiário", x: 10.5, z: 0, w: 9.5, d: 7.2, furniture: "lockers" },
      { id: "eng02", name: "Escritório de Engenharia 02", x: 0, z: 4.8, w: 10.5, d: 6.2, furniture: "office" },
      { id: "circ", name: "Circulação", x: 10.5, z: 7.2, w: 1.4, d: 3.8, furniture: null },
      { id: "ambulatorio", name: "Ambulatório", x: 11.9, z: 7.2, w: 8.1, d: 3.8, furniture: "clinic" },
      { id: "reunioes", name: "Sala de Reuniões", x: 0, z: 14.6, w: 3.4, d: 6.4, furniture: "meeting" },
      { id: "recepcao", name: "Recepção", x: 0, z: 11, w: 7.5, d: 3.6, furniture: "reception" },
      { id: "amostras", name: "Recebimento de Amostras", x: 7.5, z: 11, w: 6.5, d: 3.6, furniture: "counter" },
      { id: "corredor", name: "Circulação", x: 3.4, z: 14.6, w: 10.6, d: 1.2, furniture: null },
      { id: "eng01", name: "Escritório de Engenharia 01", x: 3.4, z: 15.8, w: 10.6, d: 5.2, furniture: "office" },
      { id: "lab", name: "Laboratório de CQ", x: 14, z: 11, w: 11, d: 10, furniture: "lab" },
    ],
    summary:
      "Centro administrativo e de controle de qualidade. Recebe as amostras da planta e garante a especificação do propilenoglicol antes da expedição.",
    facts: [
      ["Área", "335 m²"],
      ["Prancha", "02/08"],
      ["Análises", "GC · HPLC · Karl Fischer"],
    ],
    cards: [
      {
        title: "Laboratório de CQ",
        text: "Bancadas com cromatografia gasosa (GC), HPLC e titulação Karl Fischer para teor de água. Capelas de exaustão para manuseio seguro das amostras.",
      },
      {
        title: "Recebimento de amostras",
        text: "Amostras chegam do processo e do estoque de PG. Uma rede de fibra óptica conecta o prédio ao DCS da planta.",
      },
      {
        title: "Apoio ao pessoal",
        text: "Recepção, sala de reuniões, dois escritórios de engenharia, refeitório, vestiário e ambulatório — dimensionados conforme a NR-17.",
      },
      {
        title: "Por dentro do prédio",
        text: "A cobertura se abre para mostrar a planta interna: o bloco norte reúne as áreas de apoio e o bloco sul concentra recepção, escritórios e o laboratório.",
      },
    ],
  },
  {
    id: "processos",
    n: "02",
    name: "Processos",
    short: "PROCESSOS",
    color: "#F2A99B",
    area: 1749,
    pct: 9.0,
    rect: { x: 48.5, z: 9.5, w: 49, d: 37 },
    height: 3,
    kind: "process",
    summary:
      "O coração da planta. O glicerol é aquecido, vaporizado e convertido em propilenoglicol num reator de hidrogenólise de leito fixo, seguido de separação e destilação.",
    facts: [
      ["Área", "1.749 m²"],
      ["Prancha", "07/08"],
      ["Reator", "R-201 · leito fixo"],
    ],
    cards: [
      {
        title: "1 · Preparação da carga",
        text: "O glicerol (S1) é bombeado (P-101), aquecido (E-101) e passa pelo separador flash V-101, que remove voláteis enviados ao sistema de vácuo.",
      },
      {
        title: "2 · Hidrogenólise",
        text: "A carga é aquecida (E-201) e reage com H₂ (S10) no reator R-201. O glicerol é quebrado seletivamente em propilenoglicol.",
      },
      {
        title: "3 · Reciclo de H₂",
        text: "O efluente é resfriado (E-202) e separado no flash V-201. O hidrogênio não reagido volta ao reator pelo compressor C-201; uma purga (S15) controla inertes.",
      },
      {
        title: "4 · Destilação",
        text: "As colunas T-201 (fracionamento primário) e T-202 (remoção de pesados) purificam o PG, que sai resfriado (E-207) para o estoque (S21).",
      },
    ],
  },
  {
    id: "h2",
    n: "03",
    name: "Armazenamento de H₂",
    short: "H₂",
    color: "#9CC7E6",
    area: 1008,
    pct: 5.0,
    rect: { x: 9, z: 7, w: 36, d: 28 },
    height: 2,
    kind: "gas",
    summary:
      "Área aberta e ventilada que recebe o hidrogênio encanado, regula a pressão e o armazena em vasos antes de alimentar o reator.",
    facts: [
      ["Área", "1.008 m²"],
      ["Prancha", "08/08"],
      ["Vasos", "TK-201"],
    ],
    cards: [
      {
        title: "Chegada de H₂",
        text: "O hidrogênio chega por tubulação através de uma EMRP (skid de gás) e segue para a estação de regulagem de pressão.",
      },
      {
        title: "Vasos TK-201",
        text: "Vasos horizontais armazenam o H₂ pulmão. Daqui sai a corrente S10 que alimenta o reator R-201 na área de processos.",
      },
      {
        title: "Segurança",
        text: "Área aberta ventilada com zona de segurança e clareamento, protegida por barras de proteção (bollards) contra impactos de veículos.",
      },
    ],
  },
  {
    id: "glicerol",
    n: "04",
    name: "Recebimento e Tanques de Glicerol",
    short: "GLICEROL",
    color: "#F5DE8A",
    area: 1500,
    pct: 7.0,
    rect: { x: 108, z: 46, w: 50, d: 30 },
    height: 2,
    kind: "tanks",
    tanks: 4,
    summary:
      "Porta de entrada da matéria-prima: o glicerol residual da produção de biodiesel chega por caminhão e é armazenado em quatro tanques aquecidos.",
    facts: [
      ["Área", "1.500 m²"],
      ["Prancha", "04/08"],
      ["Tanques", "TK-101 A/B/C/D"],
    ],
    cards: [
      {
        title: "Descarga",
        text: "Caminhões descarregam na baia coberta junto à rua. O glicerol bruto é um coproduto do biodiesel — aqui ele ganha valor.",
      },
      {
        title: "Armazenamento aquecido",
        text: "Quatro tanques TK-101 A–D em bacia de contenção. Vapor mantém o glicerol fluido, já que ele é muito viscoso em temperatura ambiente.",
      },
      {
        title: "Envio ao processo",
        text: "O skid de bombas P-101 envia o glicerol (S2) à área de processos. Toda drenagem da bacia segue para a ETE.",
      },
    ],
  },
  {
    id: "estoque",
    n: "05",
    name: "Estoque e Expedição de Propilenoglicol",
    short: "ESTOQUE PG",
    color: "#F7C994",
    area: 1000,
    pct: 5.0,
    rect: { x: 47, z: 58, w: 50, d: 20 },
    height: 2,
    kind: "tanks",
    tanks: 3,
    summary:
      "Destino do produto final. O propilenoglicol purificado é armazenado sob atmosfera inerte e carregado em carretas para os clientes.",
    facts: [
      ["Área", "1.000 m²"],
      ["Prancha", "06/08"],
      ["Tanques", "TK-202 A/B/C"],
    ],
    cards: [
      {
        title: "Armazenamento inertizado",
        text: "Três tanques TK-202 A–C recebem o PG do processo (S21). Inertização com N₂ evita oxidação e contaminação do produto.",
      },
      {
        title: "Expedição",
        text: "Bombas P-202 A/B/C e braços de carregamento abastecem carretas na baia coberta, com balança rodoviária na entrada e na saída.",
      },
      {
        title: "Controle",
        text: "Cada lote é amostrado e enviado ao laboratório de CQ antes da liberação. Sump pit e drenagem seguem para a ETE.",
      },
    ],
  },
  {
    id: "torres",
    n: "06",
    name: "Torres de Resfriamento e Utilidades",
    short: "UTILIDADES",
    color: "#B8BEEE",
    area: 1300,
    pct: 6.24,
    rect: { x: 108, z: 7, w: 50, d: 26 },
    height: 6,
    kind: "utilities",
    summary:
      "Fornece a energia térmica e elétrica da planta: água de resfriamento, vapor da caldeira, água tratada e subestação.",
    facts: [
      ["Área", "1.300 m²"],
      ["Prancha", "05/08"],
      ["Sistemas", "Água · Vapor · Energia"],
    ],
    cards: [
      {
        title: "Torres de resfriamento",
        text: "Retiram o calor dos condensadores e resfriadores do processo. A casa de bombas faz a ida e o retorno da água de resfriamento.",
      },
      {
        title: "Caldeira a vapor",
        text: "Gera o vapor usado nos aquecedores, refervedores das colunas e no aquecimento dos tanques de glicerol. O condensado retorna à caldeira.",
      },
      {
        title: "Água e energia",
        text: "Tratamento da água de reposição (make-up) e subestação elétrica que alimenta toda a unidade.",
      },
    ],
  },
  {
    id: "ete",
    n: "07",
    name: "Estação de Tratamento de Efluentes",
    short: "ETE",
    color: "#86CDBE",
    area: 1110,
    pct: 5.2,
    rect: { x: 117, z: 94, w: 50, d: 22 },
    height: 2,
    kind: "ete",
    summary:
      "Trata todos os efluentes líquidos da planta (S5/S17/S20, lavagens e purgas) até a condição de descarte ambiental seguro.",
    facts: [
      ["Área", "1.110 m²"],
      ["Prancha", "03/08"],
      ["Tratamento", "Físico + biológico"],
    ],
    cards: [
      {
        title: "Pré-tratamento",
        text: "Gradeamento e caixa de areia retêm sólidos. O tanque de equalização e neutralização estabiliza vazão e pH.",
      },
      {
        title: "Tratamento biológico",
        text: "Um reator biológico aeróbio degrada a matéria orgânica; o decantador secundário separa o lodo da água tratada.",
      },
      {
        title: "Lodo e descarte",
        text: "O lodo é desaguado em filtro-prensa e recolhido por caminhão. A água tratada vai ao tanque final e ao descarte ambiental.",
      },
    ],
  },
  {
    id: "verde",
    n: "09",
    name: "Áreas Verdes",
    short: "ÁREAS VERDES",
    color: "#A6D97A",
    area: 1680,
    pct: 8.0,
    rects: [
      { x: 9, z: 35, w: 28, d: 22 },
      { x: 76, z: 92, w: 38, d: 28 },
    ],
    height: 0.4,
    kind: "green",
    summary:
      "Duas áreas permeáveis (616 m² e 1.064 m²) que amortecem a drenagem pluvial, melhoram o microclima e separam visualmente as zonas operacionais.",
    facts: [
      ["Área total", "1.680 m²"],
      ["Verde 01", "616 m²"],
      ["Verde 02", "1.064 m²"],
    ],
    cards: [
      {
        title: "Permeabilidade",
        text: "8% do terreno permanece permeável, reduzindo o escoamento superficial para a rede pluvial.",
      },
      {
        title: "Zona de transição",
        text: "A Área Verde 02 separa a administração da ETE; a Área Verde 01 cria um afastamento entre o H₂ e o estacionamento.",
      },
    ],
  },
  {
    id: "estacionamento",
    n: "08",
    name: "Estacionamento e Vias Internas",
    short: "ACESSO",
    color: "#C9CCD2",
    area: 7196,
    pct: 35.0,
    rect: { x: 0, z: 64, w: 30, d: 54 },
    height: 0.2,
    kind: "parking",
    summary:
      "Acesso principal pelo lado oeste. Vias internas pavimentadas conectam todos os setores e permitem a circulação de carretas de glicerol e PG.",
    facts: [
      ["Vias + estac.", "7.196 m²"],
      ["Estacionamento", "1.450 m²"],
      ["Calçadas", "3.532 m²"],
    ],
    cards: [
      {
        title: "Acesso principal",
        text: "Entrada única a oeste, controlando o fluxo de veículos leves e pesados.",
      },
      {
        title: "Logística",
        text: "As vias formam um anel em torno dos blocos, permitindo que carretas entrem, carreguem e saiam sem manobras de ré.",
      },
    ],
  },
];
