"""Gera os assets derivados do portfólio M-1000 (executar localmente, não é build do site):
- assets/demo-painel.gif, assets/demo-esp32.gif, assets/demo-lito.gif, assets/demo-api.gif
- assets/og-image.png (1200x630, prévia ao compartilhar o link)
- curriculos/kaike-guerlinguer-curriculo-web.pdf
- curriculos/kaike-guerlinguer-curriculo-iot.pdf
Uso: python scripts/gerar-assets.py   (requer Pillow e reportlab)
"""
import math
import os

from PIL import Image, ImageDraw, ImageFont

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = (12, 12, 12)
TEXTO = (244, 242, 236)
MUDO = (157, 155, 149)
AMARELO = (255, 198, 26)
CINZA = (38, 38, 38)
CIANO = (60, 200, 220)
LARANJA = (255, 140, 40)

FONTE_DIR = r"C:\Windows\Fonts"

def fonte(nome, tam):
    caminho = os.path.join(FONTE_DIR, nome)
    return ImageFont.truetype(caminho, tam) if os.path.exists(caminho) else ImageFont.load_default()

ARIAL = "arial.ttf"
ARIAL_B = "arialbd.ttf"
W, H = 640, 480
FRAMES = 24

def base(titulo):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 46], fill=(18, 18, 18))
    d.ellipse([18, 13, 38, 33], outline=AMARELO, width=2)
    d.text((50, 12), titulo, font=fonte(ARIAL_B, 20), fill=TEXTO)
    d.line([(0, 47), (W, 47)], fill=CINZA)
    return img, d

def salvar_gif(nome, desenhar):
    quadros = []
    for i in range(FRAMES):
        img = desenhar(i / FRAMES)
        quadros.append(img)
    destino = os.path.join(RAIZ, "assets", nome)
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    quadros[0].save(destino, save_all=True, append_images=quadros[1:], duration=130, loop=0, optimize=True)
    print(f"{nome}: {os.path.getsize(destino)//1024} KB")

# ---------- Painel M-1000: kanban + gráfico de finanças ----------
def demo_painel(t):
    img, d = base("PAINEL M-1000")
    cols = ["PENDENTE", "FAZENDO", "CONCLUÍDA"]
    larg, gap, x0, y0, alt = 180, 16, 32, 80, 260
    for c in range(3):
        x = x0 + c * (larg + gap)
        d.rounded_rectangle([x, y0, x + larg, y0 + alt], 6, outline=CINZA, width=2)
        d.text((x + 12, y0 + 10), cols[c], font=fonte(ARIAL_B, 14), fill=MUDO)
        for k in range(3):
            y = y0 + 44 + k * 62
            d.rounded_rectangle([x + 12, y, x + larg - 12, y + 48], 5, fill=(24, 24, 24), outline=CINZA)
            d.rectangle([x + 22, y + 12, x + 22 + 70 + k * 18, y + 20], fill=MUDO)
            d.rectangle([x + 22, y + 28, x + 22 + 44 + k * 24, y + 34], fill=(70, 70, 70))
    # cartão em movimento: coluna 0 -> 1 -> 2 ao longo do loop
    fase = (t * 3) % 1
    col = int(t * 3) % 3
    prox = (col + 1) % 3
    e = fase * fase * (3 - 2 * fase)
    x = x0 + (col * (larg + gap) + 12) * (1 - e) + (prox * (larg + gap) + 12) * e if not (col == 2 and prox == 0) else x0 + 12
    y = y0 + 44
    d.rounded_rectangle([x, y, x + larg - 24, y + 48], 5, fill=AMARELO)
    d.text((x + 10, y + 16), "TAREFA", font=fonte(ARIAL_B, 15), fill=(0, 0, 0))
    # gráfico de barras (finanças)
    d.text((32, 362), "SALDO — 6 MESES", font=fonte(ARIAL_B, 14), fill=MUDO)
    for k in range(6):
        altb = 26 + 34 * abs(math.sin(k * 1.3 + t * 6.28))
        x = 32 + k * 100
        d.rectangle([x, 452 - altb, x + 56, 452], fill=AMARELO if k == 5 else (80, 80, 80))
    return img

# ---------- ESP32 Clima: ondas do sensor ----------
def demo_esp32(t):
    img, d = base("ESP32 CLIMA M-1000")
    series = [(150, 2.1, AMARELO), (240, 3.3, TEXTO), (330, 1.4, MUDO)]
    for si, (alt, f, cor) in enumerate(series):
        pts = []
        for i in range(160):
            k = i / 159
            v = math.sin(k * f * 6 + t * 12.56 * (1 + si * .3)) * .6 + math.sin(k * f * 17 - t * 18) * .25
            pts.append((40 + k * 560, alt + v * 34))
        d.line(pts, fill=cor, width=3)
        d.ellipse([pts[-1][0] - 6, pts[-1][1] - 6, pts[-1][0] + 6, pts[-1][1] + 6], fill=cor)
    d.rounded_rectangle([40, 396, 600, 460], 8, outline=CINZA, width=2)
    d.text((58, 406), "24.3°C  sensação 26°C  umidade 68%  conforto: quente", font=fonte(ARIAL, 19), fill=TEXTO)
    d.text((58, 432), "alerta NORMAL", font=fonte(ARIAL_B, 15), fill=AMARELO)
    return img

# ---------- LITO: duas mãos + drone ----------
def demo_lito(t):
    img, d = base("LITO — DRONE POR GESTOS")
    # esqueleto simplificado de 2 mãos (aproxima/abre com o ciclo)
    abre = .5 + .5 * math.sin(t * 6.28)
    for mao, (cx, cy, cor) in enumerate([(150, 300, LARANJA), (490, 300, CIANO)]):
        base_pts = [(0, 60), (-52, -40), (-30, -110), (-6, -124), (20, -116), (48, -92), (58, -30)]
        pts = [(cx + x * (0.8 + abre * .35), cy + y * (0.8 + abre * .35) + math.sin(t * 6.28 + mao) * 6) for x, y in base_pts]
        for a, b in zip(pts, pts[1:]):
            d.line([a, b], fill=cor, width=3)
        d.line([pts[0], pts[1]], fill=cor, width=3)
        for x, y in pts:
            d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=cor)
        d.text((cx - 34, cy + 78), "ESQUERDA" if mao == 0 else "DIREITA", font=fonte(ARIAL_B, 13), fill=cor)
    # distância entre as mãos -> comando sobe/desce
    dist = 190 + abre * 90
    d.line([(320 - dist / 2, 150), (320 + dist / 2, 150)], fill=MUDO, width=2)
    d.text((268, 122), "SUBINDO ↑", font=fonte(ARIAL_B, 17), fill=AMARELO)
    # drone no centro, balançando
    cx, cy = 320, 215 + math.sin(t * 6.28) * 8
    for dx, dy in [(-34, -22), (34, -22), (-34, 22), (34, 22)]:
        d.ellipse([cx + dx - 16, cy + dy - 7, cx + dx + 16, cy + dy + 7], outline=TEXTO, width=3)
    d.line([(cx - 30, cy - 18), (cx + 30, cy + 18)], fill=TEXTO, width=3)
    d.line([(cx + 30, cy - 18), (cx - 30, cy + 18)], fill=TEXTO, width=3)
    d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], fill=AMARELO)
    d.rounded_rectangle([40, 408, 600, 452], 8, outline=CINZA, width=2)
    d.text((58, 422), "MediaPipe Hands · 2 mãos · BLE -> ESP32 (-1..+1)", font=fonte(ARIAL, 18), fill=MUDO)
    return img

# ---------- m1000-api: terminal de endpoints ----------
def demo_api(t):
    linhas = [
        ("$ npm start", TEXTO),
        ("GET  /saude            200 OK", MUDO),
        ("POST /auth/login       200  JWT", MUDO),
        ("GET  /tarefas/resumo   200 OK", TEXTO),
        ("POST /componentes/:id/movimentar", TEXTO),
        ("GET  /painel/resumo    200 OK", AMARELO),
        ("409 já emprestado · 401 sem token", LARANJA),
    ]
    img, d = base("M1000-API — TERMINAL")
    destaque = int(t * len(linhas)) % len(linhas)
    for i, (txt, cor) in enumerate(linhas):
        y = 84 + i * 52
        if i == destaque:
            d.rounded_rectangle([20, y - 8, 620, y + 32], 6, fill=(28, 28, 28))
            d.rectangle([20, y - 8, 26, y + 32], fill=AMARELO)
        d.text((44, y), txt, font=fonte(ARIAL_B if cor == AMARELO else ARIAL, 20), fill=cor if i == destaque else MUDO)
    return img

# ---------- og:image ----------
def og_image():
    img = Image.new("RGB", (1200, 630), BG)
    d = ImageDraw.Draw(img)
    cx, cy = 940, 315
    for r, cor, wdt in [(210, AMARELO, 10), (150, (255, 230, 150), 4), (95, TEXTO, 3)]:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=cor, width=wdt)
    d.ellipse([cx - 52, cy - 52, cx + 52, cy + 52], fill=(0, 0, 0), outline=TEXTO, width=3)
    for i in range(40):
        a = i * 2.4
        r = 230 + (i * 37) % 130
        x, y = cx + r * math.cos(a), cy + r * math.sin(a) * .62
        d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=MUDO)
    d.text((70, 120), "Kaike Guerlinguer", font=fonte(ARIAL_B, 72), fill=TEXTO)
    d.text((74, 215), "Desenvolvedor full stack e IoT", font=fonte(ARIAL_B, 40), fill=AMARELO)
    d.text((74, 300), "JavaScript · React · Node.js · Python", font=fonte(ARIAL, 30), fill=MUDO)
    d.text((74, 345), "ESP32 · OpenCV · MediaPipe", font=fonte(ARIAL, 30), fill=MUDO)
    d.text((74, 540), "Ponta Grossa — Paraná · github.com/M100-ROSE", font=fonte(ARIAL, 24), fill=MUDO)
    destino = os.path.join(RAIZ, "assets", "og-image.png")
    img.save(destino)
    print(f"og-image.png: {os.path.getsize(destino)//1024} KB")

# ---------- Currículos (web e IoT) ----------
LINKEDIN = "https://www.linkedin.com/in/kaike-guerlinguer-322544323/"
DOMINO = "JavaScript, React, Node.js, Python, HTML, CSS, Git"
JA_USEI = ("TypeScript, Vite, Tailwind CSS, Next.js, Vue, Svelte, Fastify, SQLite, "
           "JWT/autenticação, C++ e ESP32, OpenCV, MediaPipe, Arduino, testes (Vitest, node:test, pytest)")
EXPLORANDO = "Rust, Go, Docker, testes de ponta a ponta (E2E)"

PROJETOS = [
    ("Painel M-1000", "React 19 · TypeScript · Tailwind CSS · Vite · Vitest",
     "Dashboard pessoal com seis áreas integradas (kanban de tarefas, foco/pomodoro, hábitos com heatmap, biblioteca com empréstimos e finanças em centavos), persistência local com backup JSON/CSV e regras de negócio separadas da interface. Demo: m100-rose.github.io/painel-m1000"),
    ("ESP32 Clima M-1000", "C++17 · ESP32 · DHT22 · Arduino",
     "Estação climática caseira: núcleo C++ portátil (média móvel, sensação térmica, ponto de orvalho e alertas NORMAL/ATENÇÃO/CRÍTICO) testado no host com g++ e reutilizado no firmware ESP32 com LED/buzzer."),
    ("LITO — drone por gestos", "JavaScript · MediaPipe Hands · Canvas 2D · Web Bluetooth/BLE · ESP32/C++",
     "Drone pilotado com as duas mãos pela webcam (100% no navegador): gestos viram roll/pitch/vertical, cena 3D com telemetria, pouso automático sem gesto válido e envio por BLE ao firmware ESP32, com anti-colisão por sensores de distância."),
    ("m1000-api", "Node.js · Fastify 5 · SQLite · JWT (HS256) · node:test",
     "API REST com cinco domínios integrados (auth, estoque, tarefas, biblioteca/empréstimos e finanças), rotas protegidas por JWT, erros padronizados 400/404/409 e painel consolidado em uma chamada."),
]
VISAO = ("Visão Forma M-1000", "Python · OpenCV · MediaPipe Pose",
         "Contador de repetições e análise de forma de exercícios: 33 pontos do corpo (MediaPipe Pose), ângulos articulares e máquina de estados com histerese; processa imagem, vídeo ou webcam, com testes sintéticos em pytest.")

def curriculo(nome_arquivo, titulo, resumo, projetos):
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.lib import colors
    from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer,
                                    HRFlowable, KeepTogether)
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

    destino = os.path.join(RAIZ, "curriculos", nome_arquivo)
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    estilos = getSampleStyleSheet()
    nome = ParagraphStyle("nome", parent=estilos["Title"], alignment=0, fontSize=26, spaceAfter=2)
    cargo = ParagraphStyle("cargo", parent=estilos["Heading2"], fontSize=14, textColor=colors.HexColor("#B8860B"), spaceAfter=2)
    contato = ParagraphStyle("contato", parent=estilos["Normal"], fontSize=9.5, leading=14, textColor=colors.HexColor("#444444"))
    h = ParagraphStyle("h", parent=estilos["Heading2"], fontSize=13, spaceBefore=14, spaceAfter=6)
    corpo = ParagraphStyle("corpo", parent=estilos["Normal"], fontSize=10.5, leading=15.5)
    proj_t = ParagraphStyle("proj", parent=corpo, fontName="Helvetica-Bold", spaceBefore=8)
    proj_s = ParagraphStyle("projs", parent=corpo, fontSize=9.5, textColor=colors.HexColor("#555555"))
    linha = HRFlowable(width="100%", thickness=1.2, color=colors.HexColor("#FFC61A"), spaceBefore=4, spaceAfter=6)

    doc = SimpleDocTemplate(destino, pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                            title=f"Kaike Guerlinguer — {titulo}", author="Kaike Guerlinguer")
    uso = [Paragraph("Kaike Guerlinguer", nome), Paragraph(titulo, cargo),
           Paragraph("Ponta Grossa — Paraná, Brasil · kaikeguerlinguer@gmail.com<br/>"
                     f"<link href='{LINKEDIN}'>{LINKEDIN}</link> · "
                     "<link href='https://github.com/M100-ROSE'>github.com/M100-ROSE</link>", contato),
           linha,
           Paragraph("Resumo", h), Paragraph(resumo, corpo),
           Paragraph("Tecnologias", h),
           Paragraph(f"<b>Domino:</b> {DOMINO}.<br/><b>Já usei em projetos:</b> {JA_USEI}.<br/><b>Explorando:</b> {EXPLORANDO}.", corpo),
           Paragraph("Projetos em destaque", h)]
    for titulo_p, techs, desc in projetos:
        uso.append(KeepTogether([
            Paragraph(f"{titulo_p} &nbsp;<font color='#888888'>{techs}</font>", proj_t),
            Paragraph(desc, proj_s)]))
    uso += [
        Paragraph("Formação", h),
        Paragraph("Ensino Médio integrado ao Técnico em Desenvolvimento de Sistemas — Colégio Estadual Presidente Kennedy, Ponta Grossa/PR (conclusão em 2028). Busco minha primeira oportunidade profissional em TI (estágio/jovem aprendiz). Português (nativo).", corpo),
        Paragraph("Portfólio completo e demais repositórios: github.com/M100-ROSE", proj_s),
    ]
    doc.build(uso)
    print(f"{nome_arquivo}: {os.path.getsize(destino)//1024} KB")

if __name__ == "__main__":
    salvar_gif("demo-painel.gif", demo_painel)
    salvar_gif("demo-esp32.gif", demo_esp32)
    salvar_gif("demo-lito.gif", demo_lito)
    salvar_gif("demo-api.gif", demo_api)
    og_image()
    curriculo(
        "kaike-guerlinguer-curriculo-web.pdf",
        "Desenvolvedor full stack — Web",
        "Estudante de Desenvolvimento de Sistemas (15 anos, conclusão em 2028) que constrói aplicações completas: "
        "interfaces em React/TypeScript e APIs em Node.js/Python, do banco de dados à publicação. Trabalho principalmente com "
        "JavaScript, React, Node.js e Python, e também desenvolvo projetos com ESP32, OpenCV e MediaPipe.",
        PROJETOS)
    curriculo(
        "kaike-guerlinguer-curriculo-iot.pdf",
        "Desenvolvedor full stack e IoT",
        "Estudante de Desenvolvimento de Sistemas (15 anos, conclusão em 2028) que une software e hardware: "
        "firmware em C++ para ESP32, sensores e visão computacional com OpenCV/MediaPipe, sempre com a camada web que permite "
        "ver e controlar tudo pelo navegador. Trabalho principalmente com JavaScript, React, Node.js e Python.",
        [PROJETOS[1], PROJETOS[2], VISAO, PROJETOS[0], PROJETOS[3]])
