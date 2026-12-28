/* ============================================================
   Luz — o motor gráfico da casa (WebGL2 puro, sem bibliotecas).

   Pega a foto estática de um cômodo e a reilumina em tempo real:
   o visitante segura uma lanterna. Três passagens por quadro:

     1. CENA   foto → superfície → luz
     2. AR     o que acontece entre a superfície e o olho
     3. FILME  o que acontece dentro da câmera

   Onde mora cada técnica (procure pelo número no código):
     [1] ruído procedural    [2] mapa de normais   [3] rugosidade
     [4] oclusão de ambiente [5] céu HDR           [6] sombras suaves
     [7] reflexo planar      [8] dispersão de luz  [9] partículas
     [10] luz volumétrica    [11] desfoque de movimento
     [12] correção de cor

   Por que não há arquivos de normal/rugosidade/HDRI: seriam mais
   3 imagens por foto (e um .hdr pesa megabytes). Tudo é deduzido
   da própria foto + quatro números por cômodo: o retângulo da
   parede do fundo ("caixa"), que basta para reconstruir a sala
   como uma caixa em perspectiva e saber o que é chão ou parede.

   Se a placa não der conta, montar() devolve null e a foto comum
   (com o filtro em CSS) continua no lugar. Nada quebra.
   ============================================================ */

window.Luz = (() => {
  "use strict";

  // ---- receita de cada foto -------------------------------------
  // corte: pedaço útil da foto (tira bordas de papel) [x0,y0,x1,y1]
  // caixa: parede do fundo, na foto inteira           [x0,y0,x1,y1]
  // foco:  de onde a cena já emite luz (janela, vela, porta) [x,y,força]
  // relevo: -1 quando o escuro é que está na frente (barras da grade)
  const BASE = {
    corte: [0, 0, 1, 1], caixa: [.3, .2, .7, .65], foco: [.5, .4, 0], relevo: 1, forca: 1,
    molhado: .5, ceu: 0, vulto: 0, amb: .2, nevoa: .5, po: 1,
    corLuz: [1, .84, .62], corFoco: [1, .75, .45], corPo: [1, .9, .72],
    sombra: [.0, .006, .004], ganho: [1, 1, .95], sat: .8, contraste: 1.06
  };
  const VERDE = { sombra: [0, .008, .004], ganho: [.96, 1.02, .9] };
  const RECEITAS = {
    "saguao-0":     { ...VERDE, corte: [.015, .01, .985, .985], caixa: [.38, .25, .62, .7], foco: [.156, .603, 1.5], molhado: .55 },
    "saguao-2":     { ...VERDE, corte: [.015, .01, .985, .985], caixa: [.38, .25, .62, .7], molhado: .7, vulto: .8, amb: .13, sat: .55 },
    "sala-0":       { ...VERDE, corte: [.03, .035, .97, .955], caixa: [.15, .17, .47, .6], foco: [.265, .36, .5], molhado: .35 },
    "sala-2":       { ...VERDE, corte: [.03, .035, .97, .955], caixa: [.15, .17, .47, .6], foco: [.265, .36, .25], vulto: .9, molhado: .6, amb: .13, sat: .6 },
    "quarto-0":     { ...VERDE, corte: [.01, .01, .99, .99], caixa: [.06, .06, .82, .85], molhado: .2 },
    "quarto-2":     { ...VERDE, corte: [.01, .01, .99, .99], caixa: [.06, .06, .82, .85], molhado: .3, vulto: .5, amb: .14, sat: .6 },
    "cozinha-0":    { corte: [.01, .02, .99, .99], caixa: [.31, .02, .76, .62], molhado: .8, ganho: [1.05, .97, .8], sombra: [.012, .006, 0] },
    "cozinha-2":    { corte: [.03, .03, .95, .985], caixa: [.38, .02, .9, .6], molhado: 1, ganho: [1.1, .92, .74], sombra: [.02, .004, 0], amb: .14, sat: .7 },
    "corredor-0":   { ...VERDE, corte: [.01, .01, .99, .99], caixa: [.44, .3, .58, .65], foco: [.84, .32, .8], molhado: .65, amb: .15 },
    "corredor-2":   { ...VERDE, corte: [.01, .01, .99, .99], caixa: [.44, .3, .58, .65], foco: [.365, .73, 1.1], corFoco: [1, .12, .08], molhado: .85, vulto: .9, amb: .11 },
    "porao-0":      { corte: [.05, .03, .93, .97], caixa: [.24, .12, .86, .88], relevo: -1, molhado: .9, ganho: [1.06, .95, .92], sombra: [.014, .002, .002], sat: .6 },
    "porao-2":      { corte: [.03, .02, .97, .98], caixa: [.42, .24, .57, .44], molhado: .5, vulto: .7, ganho: [1.14, .9, .84], sombra: [.022, 0, 0], amb: .1, nevoa: 1 },
    "criancas-0":   { corte: [.05, .01, .97, .99], caixa: [.2, -.05, .95, .45], molhado: .25, corLuz: [1, .84, .74], ganho: [1, .95, 1.06], sombra: [.008, .004, .016] },
    "criancas-2":   { corte: [.05, .01, .97, .99], caixa: [.2, -.05, .95, .45], molhado: .4, vulto: .8, corLuz: [1, .78, .74], ganho: [1, .9, 1.06], sombra: [.012, .002, .018], amb: .12, sat: .55 },
    "escritorio-0": { corte: [.01, .01, .97, .99], caixa: [.33, -.05, .98, .75], molhado: .2, nevoa: 1, ganho: [1.08, .98, .8], sombra: [.012, .006, 0], sat: .95 },
    "escritorio-2": { corte: [.01, .01, .97, .99], caixa: [.33, -.05, .98, .75], molhado: .2, nevoa: 1.2, vulto: .7, ganho: [1.1, .94, .74], sombra: [.016, .006, 0], amb: .13, sat: .8 },
    // a lavanderia limpa quase não é tratada: ela TEM que parecer outro site
    "lavanderia-0": { corte: [0, 0, 1, 1], caixa: [.39, .14, .94, .85], amb: .72, forca: .22, molhado: .9, nevoa: 0, po: 0, corLuz: [1, 1, 1], sombra: [0, 0, 0], ganho: [1, 1.01, 1.02], sat: 1, contraste: 1, limpo: 1 },
    "lavanderia-2": { corte: [0, 0, 1, 1], caixa: [.33, .08, .92, .62], molhado: 1.1, vulto: .8, amb: .28, corLuz: [.86, .94, 1], ganho: [1.1, .96, 1], sombra: [.02, 0, .002], sat: 1.05 },
    "sotao-0":      { corte: [.01, .01, .93, .98], caixa: [.02, .15, .62, .6], molhado: .1, nevoa: 1.1, po: 1.6, ganho: [1.06, .98, .82], sombra: [.01, .006, 0] },
    "sotao-1":      { corte: [.01, .01, .93, .98], caixa: [.02, .15, .62, .6], foco: [.5, .6, .6], corFoco: [1, .62, .18], molhado: .1, nevoa: 1.2, po: 1.6, ganho: [1.12, .96, .7], sombra: [.016, .008, 0], amb: .14 },
    "sotao-2":      { corte: [.01, .01, .93, .98], caixa: [.02, .15, .62, .6], molhado: .1, vulto: 1, nevoa: 1, po: 1.3, ganho: [1.02, .94, .86], sombra: [.014, .002, .002], amb: .1, sat: .5 },
    "varanda-0":    { corte: [0, 0, 1, 1], caixa: [.2, 0, .8, .7], foco: [.63, .57, .6], ceu: 1, amb: .62, molhado: .3, nevoa: .8, po: .8, corPo: [.7, .82, 1], sombra: [.002, .005, .014], ganho: [.94, 1, 1.12], sat: .9 },
    "varanda-2":    { corte: [0, 0, 1, 1], caixa: [.2, 0, .8, .7], foco: [.527, .198, 1.3], corFoco: [1, .6, .22], ceu: 2, amb: .7, molhado: .4, nevoa: 1.5, po: 1, corPo: [.8, .7, .8], sombra: [.012, .002, .012], ganho: [1.05, .94, 1.06], sat: .8 }
  };
  const receita = (nome) => ({ ...BASE, ...(RECEITAS[nome] || {}) });

  // ---- shaders ---------------------------------------------------
  const VERT = `#version 300 es
  out vec2 uv;
  void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv = vec2(p.x, 1.-p.y); gl_Position = vec4(p*2.-1., 0, 1); }`;

  // [1] ruído procedural: valor + fbm. Alimenta poças, névoa, nuvens,
  // chama, madeira da porta, dissolução entre fotos e o grão do filme.
  // smoothstep com bordas invertidas é indefinido em GLSL e muda de placa
  // para placa; esta versão dá o mesmo resultado em todas
  const SM = `float sm(float a, float b, float x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*(3.-2.*x); }`;
  const RUIDO = `
  ${SM}
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float ruido(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ float a=.5, s=0.; mat2 m=mat2(.8,.6,-.6,.8);
    for(int i=0;i<5;i++){ s+=a*ruido(p); p=m*p*2.03+17.; a*=.5; } return s; }
  const vec3 LUM = vec3(.2126,.7152,.0722);`;

  const CENA = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 cor;
  uniform sampler2D fA, fB;
  uniform vec4 corteA, corteB, cxA, cxB;
  uniform float troca, t, asp, relevo, molhado, ceu, vulto, amb, aberta, limpo;
  uniform vec3 luz, corLuz; uniform vec2 cam;
  ${RUIDO}
  // as duas fotos se dissolvem uma na outra como papel queimando [1]
  float queima(vec2 p){ return sm(-.12,.12, troca*1.24-.12 - fbm(p*5.)*1.0+.0); }
  vec3 foto(vec2 p, float lod){
    p = clamp(p, .002, .998);
    vec3 a = textureLod(fA, mix(corteA.xy, corteA.zw, p), lod).rgb;
    if (troca <= 0.) return a*a;
    vec3 b = textureLod(fB, mix(corteB.xy, corteB.zw, p), lod).rgb;
    a = mix(a, b, queima(p)); return a*a;              // ~sRGB → linear
  }
  float altura(vec2 p, float lod){ return sqrt(dot(foto(p,lod), LUM))*relevo; }

  // a sala como caixa em perspectiva: devolve posição e normal
  vec4 cx;
  void sala(vec2 p, out vec3 pos, out vec3 n, out float chao, out vec2 k2){
    vec2 vp=(cx.xy+cx.zw)*.5, h=(cx.zw-cx.xy)*.5, d=(p-vp)/h;
    float kx=abs(d.x), ky=abs(d.y), k=max(1., max(kx,ky)), z=1./k;
    pos = vec3((p-vp)*vec2(asp,1.)*z, z);
    float lado = sm(-.1,.1,kx-ky), fora = sm(1.,1.12,k);
    vec3 np = mix(vec3(0,-sign(d.y),0), vec3(-sign(d.x),0,0), lado);
    n = normalize(mix(vec3(0,0,-1), np, fora));
    chao = fora*(1.-lado)*step(0.,d.y);
    k2 = vec2(abs(kx-ky), k);
  }

  // [5] céu HDR procedural: direção → radiância (a lua passa de 1.0
  // de propósito; quem comprime é a correção de cor, no fim)
  vec3 ceuHDR(vec2 p, out float lua){
    vec2 e = vec2((p.x-.5)*2.2, (1.-p.y)*1.4);
    vec3 c = ceu>1.5 ? mix(vec3(.05,.02,.045), vec3(.012,.008,.02), e.y) : mix(vec3(.10,.17,.30), vec3(.02,.05,.13), e.y);
    vec2 q = e*vec2(1.6,3.2)/(1.6-e.y*.6) + vec2(t*.012,0);
    float nuv = sm(.35,.8, fbm(q*1.7+fbm(q*2.3)*.9));
    vec2 L = ceu>1.5 ? vec2(.62,1.12) : vec2(-.62,1.16);
    float d = length(e-L);
    lua = sm(.085,.075,d);
    vec3 cl = ceu>1.5 ? vec3(1.,.5,.38) : vec3(.85,.93,1.);
    float est = step(.9965, hash(floor(e*150.)))*sm(.32,.0,length(fract(e*150.)-.5))*2.*(.5+.5*sin(t*1.3+e.x*90.));
    c += est*.5*(1.-nuv);
    c += cl*(lua*(2.6+2.4*ruido(e*26.)) + .22*exp(-d*4.))*(1.-nuv*.75);
    c += cl*nuv*(.03+.20*exp(-d*3.));
    return c;
  }

  // vulto: a sombra de alguém entre a lanterna e a parede
  float corpo(vec2 p){
    float cab = length(p-vec2(0,-.36))-.085;
    vec2 q = abs(p-vec2(0,.1))-vec2(.085+.05*sm(-.3,-.12,p.y),.34);
    float tr = length(max(q,0.))-.05;
    float h = clamp(.5+.5*(tr-cab)/.1,0.,1.);
    return mix(tr,cab,h)-.1*h*(1.-h);
  }

  void main(){
    // proporção da caixa no espaço já cortado, interpolada na troca
    vec4 a = (cxA-corteA.xyxy)/(corteA.zw-corteA.xy).xyxy;
    vec4 b = (cxB-corteB.xyxy)/(corteB.zw-corteB.xy).xyxy;
    cx = mix(a, b, step(.5,troca));

    vec3 pos, n, lp, ln; float chao, c0; vec2 k2, k3;
    sala(uv, pos, n, chao, k2);
    // paralaxe: o que está perto anda mais que a parede do fundo
    vec2 p = (uv-.5)*.965+.5 + cam*(k2.y-1.)*.010;
    sala(p, pos, n, chao, k2);

    vec3 base = foto(p, 0.);
    float lBaixa = sqrt(dot(foto(p,4.5),LUM)), l0 = sqrt(dot(base,LUM));
    // tira parte do flash que já veio na foto, senão a lanterna não manda
    vec3 alb = base / mix(1., .28+1.15*lBaixa, mix(.62,.0,limpo));

    // [2] mapa de normais: relevo fino (textura) + relevo largo (volumes)
    vec2 e = vec2(1./620., 1./465.);
    vec2 g = vec2(altura(p+vec2(e.x,0),.6)-altura(p-vec2(e.x,0),.6), altura(p+vec2(0,e.y),.6)-altura(p-vec2(0,e.y),.6))*1.5;
    g += vec2(altura(p+vec2(e.x*5.,0),3.)-altura(p-vec2(e.x*5.,0),3.), altura(p+vec2(0,e.y*5.),3.)-altura(p-vec2(0,e.y*5.),3.))*1.1;

    // [3] rugosidade: liso onde a foto é uniforme e clara (louça, metal,
    // verniz), áspero onde há textura; poças [1] viram espelho no chão
    float textura = clamp(length(g)*2.2,0.,1.);
    float rug = clamp(.86 - .42*sm(.35,.95,l0) + .3*textura, .16, 1.);
    float poca = chao*sm(.46,.62, fbm(pos.xz*vec2(9.,5.)/max(pos.z,.2)+3.))*clamp(molhado,0.,1.2);
    rug = mix(rug, .07, clamp(poca,0.,1.));
    vec3 N = normalize(n + vec3(-g,0.)*mix(1.,.12,clamp(poca,0.,1.)));

    // [4] oclusão: quinas da caixa + frestas (vizinhança mais clara que o ponto)
    float fora = sm(1.,1.1,k2.y);
    float ao = 1. - .38*fora*exp(-k2.x*7.) - .3*exp(-abs(k2.y-1.)*9.)*step(.04,cx.z-cx.x);
    ao *= 1. - .55*clamp((lBaixa-l0)*1.5,0.,1.);
    ao = mix(ao, 1., limpo*.7);

    // a lanterna paira um pouco à frente da superfície apontada
    sala(luz.xy, lp, ln, c0, k3);
    vec3 L = lp*vec3(.72,.72,1.) - vec3(0,.02,.20*lp.z+.06);
    vec3 dl = L-pos; float d2 = dot(dl,dl); vec3 Ld = normalize(dl);
    float dt = length((p-luz.xy)*vec2(asp,1.));
    float cone = sm(.62,.02,dt);
    float quente = exp(-dt*dt*16.);

    // [6] sombras suaves: marcha até a luz pelo relevo; quanto mais longe
    // está quem bloqueia, mais larga a penumbra
    float h0 = altura(p,1.5), oc = 0.; vec2 rumo = luz.xy-p; float jit = hash(p*911.+fract(t));
    for (int i=1;i<=14;i++){
      float s = (float(i)-jit)/14.; vec2 q = p+rumo*min(1.,.16/max(length(rumo),.001))*s;
      oc = max(oc, (altura(q,1.+s*3.)-h0-s*.16)*(1.-s*.75)*3.2);
    }
    float vultoS = 0.;
    float som = 1.-clamp(oc,0.,.86)*sm(.02,.12,dt);

    // o vulto usa a mesma ideia: penumbra pela distância à luz
    if (vulto>0.){
      vec2 vc=(cx.xy+cx.zw)*.5;
      // ao lado do facho, puxando para o meio da sala: no escuro total ninguém o veria
      float lado = clamp((mix(vc.x,.5,.6)-luz.x)*5.,-1.,1.);
      vec2 c = vec2(luz.x+lado*.17+.03*sin(t*.31), .47+.03*sin(t*.4));
      float pen = .022+.06*length(luz.xy-c);
      float sd = corpo((p-c)*vec2(asp,1.)/(.86+.08*sin(t*.23)));
      float quando = sm(.42,.66, ruido(vec2(t*.16,7.)));
      vultoS = vulto*quando*(1.-sm(-pen,pen,sd))*(1.-.6*chao);
      som *= 1.-.97*vultoS;
    }

    float dif = max(dot(N,Ld),0.)*.75+.25;
    vec3 V = normalize(vec3(0,0,0)-pos), H = normalize(Ld+V);
    float esp = pow(max(dot(N,H),0.), mix(260.,6.,rug))*(1.-rug)*2.4*sm(.10,.42,l0);   // vão escuro não é verniz
    float queda = 1./(1.+d2*14.);
    vec3 lz = corLuz*luz.z*som*(cone*1.25+quente*.9)*(.45+.75*queda);
    vec3 c = alb*(amb*ao*(1.-.6*vultoS)*mix(vec3(1),vec3(.8,.92,1.),.5) + lz*dif*mix(1.,ao,.6)) + esp*lz*.5;

    // [7] reflexo planar: o chão devolve a sala, espelhada na linha em que
    // encosta na parede; a rugosidade escolhe o quanto embaça
    if (chao>.01){
      vec2 m = vec2(p.x, 2.*cx.w-p.y) + N.xy*.012 + (ruido(p*70.+t*.2)-.5)*.004;
      if (m.y>0.){
        float fres = .04+.96*pow(1.-clamp(pos.z<1.?abs(V.y):0.,0.,1.),4.);
        vec3 r = foto(m, 1.+rug*5.);
        float fm = length((m-luz.xy)*vec2(asp,1.));
        r *= amb*1.2 + corLuz*luz.z*1.4*sm(.6,.0,fm) + lz*.5;
        float f = chao*mix(.05,.62,clamp(poca,0.,1.))*(.35+.65*fres)*molhado*sm(0.,.1,m.y);
        c = mix(c, c*.45+r, clamp(f,0.,.85));
      }
    }

    if (ceu>0.){
      // onde a foto é céu? parte alta, sem detalhe por perto, azulada
      vec3 f3 = foto(p,2.);
      float lc = sqrt(dot(f3,LUM));
      float lim = ceu>1.5 ? .15 : .34;
      float m = sm(lim, lim+.14, sqrt(dot(base,LUM)))*sm(.52,.30,p.y);
      // a casa fica de fora da máscara (janelas também refletem azul)
      m *= 1.-sm(.30,.24,abs(p.x-.53))*sm(.10,.16,p.y);
      float lua; vec3 s = ceuHDR(p, lua);
      c = mix(c, c*.30+s, m);
      // o mesmo céu ilumina a cena por cima (é para isso que serve um HDRI)
      c += alb*(ceu>1.5?vec3(.05,.02,.03):vec3(.03,.055,.09))*max(-N.y,0.)*ao;
    }
    if (any(isnan(c)) || any(isinf(c))) c = vec3(0);   // um pixel inválido contaminaria o rastro inteiro
    cor = vec4(clamp(c,0.,40.)*aberta, 1.);
  }`;

  // [9] partículas: poeira que só existe onde a luz alcança
  const PO_V = `#version 300 es
  precision highp float;
  uniform float t, asp, px, tipo, aberta; uniform vec3 luz, corPo; uniform vec2 cam;
  out float a; out vec3 c;
  ${SM}
  float h(float n){ return fract(sin(n*127.1)*43758.5453); }
  void main(){
    float i=float(gl_VertexID), z=.35+h(i+.3)*1.3;
    vec2 p = vec2(h(i), h(i+.7));
    p += vec2(sin(t*.13*z+i)*.05 + t*.006*(h(i+2.)-.3), t*mix(.008,-.02,tipo)*z + cos(t*.17+i*2.)*.02);
    p = fract(p + cam*z*.02);
    float d = length((p-luz.xy)*vec2(asp,1.));
    float pisca = .55+.45*sin(t*(1.+h(i+5.)*2.)+i);
    a = (.05 + 1.1*luz.z*sm(.42,.0,d))*pisca*aberta/(.6+z*.7);
    c = corPo;
    gl_Position = vec4(p.x*2.-1., 1.-p.y*2., 0, 1);
    gl_PointSize = px*(1.4+z*z*3.4);
  }`;
  const PO_F = `#version 300 es
  precision mediump float; in float a; in vec3 c; out vec4 cor;
  ${SM}
  void main(){ float d=length(gl_PointCoord-.5)*2.; cor=vec4(c*a*sm(1.,.0,d)*.55,0.); }`;

  const AR = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 cor;
  uniform sampler2D cena, antes;
  uniform float t, asp, nevoa, mistura, aberta, medo; uniform vec3 luz, corLuz, foco, corFoco; uniform vec2 vel;
  ${RUIDO}
  vec2 tx(vec2 p){ return vec2(p.x,1.-p.y); }
  vec3 le(vec2 p,float l){ return textureLod(cena, tx(clamp(p,.002,.998)), l).rgb; }
  void main(){
    // [8] dispersão: a lente separa as cores nas bordas...
    vec2 r = uv-.5; float q = dot(r,r)*(.010+.016*medo);
    // [11] ...e o movimento da lanterna borra a leitura na direção dele
    vec3 c = vec3(0);
    for(int i=0;i<5;i++){ vec2 o = vel*(float(i)/4.-.5);
      c += vec3(le(uv+o+r*q,0.).r, le(uv+o,0.).g, le(uv+o-r*q,0.).b); }
    c /= 5.;
    // ...e o ar e a gelatina do filme espalham o que é muito claro (halo)
    vec3 b = max(le(uv,3.)-.55,0.)*.35 + max(le(uv,4.5)-.4,0.)*.4 + max(le(uv,6.)-.25,0.)*.35;
    c += b*vec3(1.15,.85,.7);

    // [10] luz volumétrica. a) raios saindo da fonte da cena
    float jit = hash(uv*731.+fract(t)); vec3 v = vec3(0);
    if (foco.z>0.){
      vec2 p=uv, d=(foco.xy-uv)/18.; float w=1.;
      for(int i=0;i<18;i++){ p+=d*(i==0?jit:1.); v += clamp(le(p,2.5)-.16,0.,.7)*w; w*=.93; }
      float df=length((uv-foco.xy)*vec2(asp,1.));
      float ch=.82+.18*ruido(vec2(t*3.1,2.));
      v = (v/18.*1.5*corFoco*exp(-df*2.6) + corFoco*.16*exp(-df*5.5))*foco.z*ch;
    }
    // b) o feixe da lanterna, que sai da mão do visitante
    vec2 A=vec2(.5+(luz.x-.5)*.25,1.18), S=vec2(asp,1.), ab=(luz.xy-A)*S, ap=(uv-A)*S;
    float h=clamp(dot(ap,ab)/dot(ab,ab),0.,1.15), larg=mix(.02,.25,h);
    float feixe=sm(larg,0.,length(ap-ab*h))*sm(1.15,.8,h)*sm(.15,.95,h);
    float ne=fbm(uv*vec2(3.*asp,3.)+vec2(t*.05,-t*.03)+fbm(uv*4.-t*.02));
    v += corLuz*luz.z*feixe*(.02+.20*ne*ne)*1.0;
    v += corLuz*luz.z*.05*exp(-length((uv-luz.xy)*S)*6.)*(.5+ne);
    c += v*nevoa*aberta;
    // névoa rasteira
    c += vec3(.55,.62,.6)*.035*nevoa*sm(.55,1.,uv.y)*sm(.35,.75,ne)*aberta;

    // [11] acumulação: o quadro anterior ainda não apagou
    cor = vec4(mix(c, texture(antes, tx(uv)).rgb, mistura), 1.);
  }`;

  const FILME = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 cor;
  uniform sampler2D cena; uniform vec3 sombra, ganho; uniform float t, sat, contraste, medo, limpo;
  ${RUIDO}
  vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
  void main(){
    vec3 c = texture(cena, vec2(uv.x,1.-uv.y)).rgb;
    // [12] correção de cor: exposição → sombras/realces → ACES →
    // saturação → contraste. É ela que une 23 fotos num álbum só.
    c = c*mix(1.05,.95,limpo)*ganho + sombra;
    c = mix(aces(c), min(c,1.), limpo);
    float l = dot(c,LUM);
    c = mix(vec3(l), c, sat*(1.-.25*medo));
    c = pow(max(c,0.), vec3(1./2.2));
    c = clamp((c-.5)*contraste+.5, 0., 1.);
    vec2 r=uv-.5; c *= mix(1.-dot(r,r)*.95, 1., limpo*.85);
    float g = hash(uv*vec2(917.,653.)+fract(t*7.13)*31.)-.5;
    c += g*mix(.075,.012,limpo)*(1.-.6*l);
    cor = vec4(c,1.);
  }`;

  // ---- utilidades WebGL ------------------------------------------
  function programa(gl, vs, fs) {
    const pr = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([tipo, src]) => {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
      gl.attachShader(pr, s);
    });
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) || "link");
    const loc = {};
    const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(pr, i); loc[u.name] = [gl.getUniformLocation(pr, u.name), u.type]; }
    return {
      usar(vals) {
        gl.useProgram(pr);
        for (const k in vals) {
          const u = loc[k]; if (!u) continue;            // o compilador descarta uniforms sem uso
          const v = vals[k];
          if (u[1] === gl.SAMPLER_2D) gl.uniform1i(u[0], v);
          else if (typeof v === "number") gl.uniform1f(u[0], v);
          else gl["uniform" + v.length + "fv"](u[0], v);
        }
      }
    };
  }

  // roda cada etapa isolada e conta o que esta máquina aceita (diagnostico.html)
  function diagnostico() {
    const r = [], gl = document.createElement("canvas").getContext("webgl2");
    r.push(["WebGL2", !!gl, gl ? "" : "desligado ou sem suporte neste navegador"]);
    if (!gl) return r;
    const d = gl.getExtension("WEBGL_debug_renderer_info");
    r.push(["placa de vídeo", true, String(gl.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : gl.RENDERER))]);
    r.push(["cor em ponto flutuante", !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")), ""]);
    [["porta", VERT, PORTA], ["cena", VERT, CENA], ["partículas", PO_V, PO_F], ["ar", VERT, AR], ["filme", VERT, FILME]].forEach(([n, v, f]) => {
      try { programa(gl, v, f); r.push(["shader: " + n, true, ""]); } catch (e) { r.push(["shader: " + n, false, String(e.message).slice(0, 400)]); }
    });
    return r;
  }

  const CALMO = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ============================================================
  //  montar(quadro) → { foto(nome,url), acender(), falhou }
  // ============================================================
  function montar(quadro, opts = {}) {
    let gl, tela;
    try {
      tela = document.createElement("canvas");
      gl = tela.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
      if (!gl) return null;
      // sem ponto flutuante não há HDR: melhor a foto comum que um remendo
      if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return null;
    } catch { return null; }

    let pCena, pPo, pAr, pFilme;
    try {
      pCena = programa(gl, VERT, CENA); pPo = programa(gl, PO_V, PO_F);
      pAr = programa(gl, VERT, AR); pFilme = programa(gl, VERT, FILME);
    } catch (e) { console.warn("Luz: shader recusado, usando a foto comum.", e); return null; }

    tela.className = "luz";
    tela.setAttribute("aria-hidden", "true");            // a <img> continua sendo a versão acessível
    gl.bindVertexArray(gl.createVertexArray());

    let W = 0, H = 0, escala = 1, alvos = [];
    function alvo(mips) {
      const tex = gl.createTexture(), fb = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(W, H))) + 1 : 1, gl.RGBA16F, W, H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb };
    }
    function medir() {
      const larg = Math.min(quadro.clientWidth * Math.min(devicePixelRatio || 1, 1.75), 960) * escala;
      const w = Math.max(160, Math.round(larg)), h = Math.max(120, Math.round(larg * quadro.clientHeight / Math.max(quadro.clientWidth, 1)));
      if (w === W && h === H) return;
      W = w; H = h; tela.width = W; tela.height = H;
      alvos.forEach((a) => { gl.deleteTexture(a.tex); gl.deleteFramebuffer(a.fb); });
      alvos = [alvo(true), alvo(false), alvo(false)];
      limpo = true;
    }

    let limpo = true;                                     // sem histórico: não misturar com lixo
    let atual = null, proxima = null, troca = 0;
    let aceso = 0, querAceso = false, morto = false, rodando = false, visivel = true;
    const luz = { x: .5, y: .45, tx: .5, ty: .45, na: 0 };
    let vx = 0, vy = 0, camx = 0, camy = 0, ult = 0, t = Math.random() * 40, lentos = 0, amostras = 0, tPo = 0;

    const url2tex = new Map();
    function carregar(nome, url) {
      if (url2tex.has(url)) return url2tex.get(url);
      const pr = new Promise((ok, erro) => {
        const im = new Image();
        im.onload = () => {
          try {
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im);  // file:// lança aqui → foto comum
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            // encaixe "cover": cada foto tem proporção própria (a lavanderia é mais larga)
            const r = receita(nome), c = r.corte.slice();
            const ar = (im.width * (c[2] - c[0])) / (im.height * (c[3] - c[1])), q = quadro.clientWidth / Math.max(quadro.clientHeight, 1) || 4 / 3;
            if (ar > q) { const s = (c[2] - c[0]) * (1 - q / ar) / 2; c[0] += s; c[2] -= s; }
            else { const s = (c[3] - c[1]) * (1 - ar / q) / 2; c[1] += s; c[3] -= s; }
            const f = [(r.foco[0] - c[0]) / (c[2] - c[0]), (r.foco[1] - c[1]) / (c[3] - c[1]), r.foco[2]];
            ok({ tex, r: { ...r, corte: c, foco: f, limpo: r.limpo || 0 } });
          } catch (e) { erro(e); }
        };
        im.onerror = () => erro(new Error("sem arquivo"));
        im.src = url;
      });
      url2tex.set(url, pr);
      return pr;
    }

    // ---- a lanterna segue o ponteiro (ou o dedo) ----
    const mover = (e) => {
      const r = quadro.getBoundingClientRect();
      luz.tx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      luz.ty = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      luz.na = 4;                                         // segundos até a mão voltar a vagar sozinha
      acordar();
    };
    quadro.addEventListener("pointermove", mover);
    quadro.addEventListener("pointerdown", mover);

    const lerp = (a, b, k) => a + (b - a) * k;
    const mix3 = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));

    function desenhar(agora) {
      rodando = false;
      if (morto || !atual || !visivel || document.hidden) return;
      const dt = Math.min(.05, (agora - ult) / 1000 || .016);
      // a placa não acompanha? menos resolução antes de menos quadros
      if (ult && ++amostras > 20 && amostras < 200) {
        if (agora - ult > 40) lentos++;
        if (amostras % 45 === 0) { if (lentos > 22 && escala > .45) { escala *= .72; medir(); } lentos = 0; }
      }
      ult = agora; t += CALMO ? 0 : dt;
      const mexendo = luz.na > 0; luz.na -= dt;
      if (!mexendo && !CALMO) { luz.tx = .5 + .30 * Math.sin(t * .31); luz.ty = .46 + .17 * Math.sin(t * .47 + 1); }
      const k = 1 - Math.pow(mexendo ? .0008 : .2, dt), ax = luz.x, ay = luz.y;
      luz.x += (luz.tx - luz.x) * k; luz.y += (luz.ty - luz.y) * k;
      vx = lerp(vx, luz.x - ax, .5); vy = lerp(vy, luz.y - ay, .5);
      camx = lerp(camx, luz.x - .5, .06); camy = lerp(camy, luz.y - .5, .06);
      aceso = lerp(aceso, querAceso ? 1 : 0, 1 - Math.pow(.12, dt));
      if (CALMO) aceso = querAceso ? 1 : 0;

      if (proxima) {
        troca += CALMO ? 1 : dt / 1.6;
        if (troca >= 1) { atual = proxima; proxima = null; troca = 0; }
      }
      const A = atual, B = proxima || atual, m = Math.min(1, troca), ra = A.r, rb = B.r;
      const g = (c) => Array.isArray(ra[c]) ? mix3(ra[c], rb[c], m) : lerp(ra[c], rb[c], m);
      const medo = opts.medo ? opts.medo() : 0;
      // tremulação lenta e rasa de propósito: nada de estroboscópio
      const forca = (1.15 + .10 * Math.sin(t * 5.1) * Math.sin(t * 2.3) - .12 * medo) * aceso * g("forca");
      const asp = W / H, luzU = [luz.x, luz.y, forca], cam = [camx, camy], corLuz = g("corLuz");

      gl.viewport(0, 0, W, H); gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, alvos[0].fb);
      pCena.usar({ fA: 0, fB: 1, corteA: ra.corte, corteB: rb.corte, cxA: ra.caixa, cxB: rb.caixa, troca: m, t, asp,
        relevo: m < .5 ? ra.relevo : rb.relevo, molhado: g("molhado"), ceu: m < .5 ? ra.ceu : rb.ceu, vulto: CALMO ? 0 : g("vulto"),
        amb: g("amb"), aberta: aceso, limpo: g("limpo"), luz: luzU, corLuz, cam });
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const po = g("po");
      if (po > 0 && !CALMO) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        pPo.usar({ t, asp, px: W / 640, tipo: ra.ceu ? 1 : 0, aberta: aceso, luz: luzU, corPo: g("corPo"), cam });
        gl.drawArrays(gl.POINTS, 0, Math.round(110 * po));
        gl.disable(gl.BLEND);
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, alvos[0].tex); gl.generateMipmap(gl.TEXTURE_2D);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, alvos[1].tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, alvos[2].fb);
      const v = Math.min(1, Math.hypot(vx, vy) * 30);
      pAr.usar({ cena: 0, antes: 1, t, asp, nevoa: g("nevoa"), mistura: limpo || CALMO ? 0 : .28 + .34 * v, aberta: aceso, medo,
        luz: luzU, corLuz, foco: g("foco"), corFoco: g("corFoco"), vel: CALMO ? [0, 0] : [vx * .35, vy * .35] });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      limpo = false;
      [alvos[1], alvos[2]] = [alvos[2], alvos[1]];

      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, alvos[1].tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      pFilme.usar({ cena: 0, sombra: g("sombra"), ganho: g("ganho"), t, sat: g("sat"), contraste: g("contraste"), medo, limpo: g("limpo") });
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (!tela.parentNode) { quadro.insertBefore(tela, quadro.firstChild); quadro.classList.add("com-luz"); }
      // com "reduzir movimento" só redesenha quando algo muda
      if (!CALMO || proxima || Math.hypot(luz.tx - luz.x, luz.ty - luz.y) > .002) acordar();
    }
    function acordar() {
      if (rodando || morto || !atual || !visivel || !querAceso || document.hidden) return;
      rodando = true; requestAnimationFrame(desenhar);
    }

    if (window.IntersectionObserver) new IntersectionObserver((es) => { visivel = es[es.length - 1].isIntersecting; ult = 0; acordar(); }).observe(quadro);
    document.addEventListener("visibilitychange", () => { ult = 0; acordar(); });
    window.addEventListener("resize", () => { if (!morto) { medir(); acordar(); } });
    // celular tomou a GPU de volta: devolve a foto comum, sem tela preta
    tela.addEventListener("webglcontextlost", desistir);
    function desistir() { morto = true; tela.remove(); quadro.classList.remove("com-luz"); if (opts.aoFalhar) opts.aoFalhar(); }

    return {
      // primeira chamada define a cena; as seguintes dissolvem até a nova
      foto(nome, url) {
        return carregar(nome, url).then((f) => {
          if (morto) return;
          medir();
          if (!atual || !querAceso) { atual = f; proxima = null; troca = 0; }
          else if (f !== atual) { if (proxima) atual = proxima; proxima = f; troca = 0; }
          acordar();
        }).catch((e) => { if (!atual) desistir(); throw e; });
      },
      acender() { querAceso = true; ult = 0; acordar(); },
      get vivo() { return !morto && !!tela.parentNode; }
    };
  }

  // ============================================================
  //  A porta de entrada: madeira inteira feita de ruído [1], com
  //  normais [2], rugosidade [3], oclusão [4] e sombra [6].
  // ============================================================
  const PORTA = `#version 300 es
  precision highp float; in vec2 uv; out vec4 cor;
  uniform float t, asp, fresta; uniform vec2 luz;
  ${RUIDO}
  float painel(vec2 p, vec2 c, vec2 h){ vec2 q=abs(p-c)-h; return max(q.x,q.y); }
  float veio(vec2 p){ float f=fbm(vec2(p.x*7.,p.y*1.1)+4.); return fbm(vec2(p.x*46.+f*5., p.y*2.2)); }
  float alt(vec2 p){
    float a=painel(p,vec2(.27*asp,.25),vec2(.155*asp,.17)), b=painel(p,vec2(.73*asp,.25),vec2(.155*asp,.17));
    float c=painel(p,vec2(.27*asp,.74),vec2(.155*asp,.18)), d=painel(p,vec2(.73*asp,.74),vec2(.155*asp,.18));
    float s=min(min(a,b),min(c,d));
    float h=.9; h-=.55*sm(.012,-.004,s); h+=.45*sm(-.03,-.052,s);
    h+=(veio(p)-.5)*.32; h-=.5*sm(.60,.72,fbm(p*vec2(9.,3.)+20.))*.35;
    // arranhões, perto da maçaneta: alguém quis sair
    for(int i=0;i<5;i++){ float k=float(i); vec2 q=p-vec2((.60+k*.035)*asp,.60+k*.012); q.x+=q.y*.28+(ruido(vec2(q.y*22.,k))-.5)*.012;
      h-=.4*sm(.0045,.0,abs(q.x))*sm(.10,.03,abs(q.y)); }
    return h;
  }
  void main(){
    vec2 p=vec2(uv.x*asp,uv.y); float e=.0022, h=alt(p);
    vec3 N=normalize(vec3((h-alt(p+vec2(e,0)))*5.,(h-alt(p+vec2(0,e)))*5.,1.));
    float v=veio(p), g=fbm(p*3.+9.);
    vec3 alb=mix(vec3(.055,.024,.010),vec3(.20,.095,.040),sm(.25,.75,v))*mix(.55,1.1,g);
    float rug=clamp(.42+.45*g,.2,1.);
    float ao=clamp(.35+h*.75,.2,1.)*(1.-.55*sm(.86,1.,max(abs(uv.x-.5),abs(uv.y-.5))*2.));
    vec3 LP=vec3(luz.x*asp,luz.y,.34);
    // maçaneta: esfera de latão com sombra suave na madeira
    vec2 mc=vec2(.90*asp,.515); float R=.026, dm=length(p-mc); float metal=0.;
    vec2 sd=(mc-LP.xy)*.16; float som=1.-.75*sm(R*2.1,R*.5,length(p-mc-sd));
    if(dm<R){ metal=1.; vec2 q=(p-mc)/R; N=normalize(vec3(q,sqrt(1.-dot(q,q)))); alb=vec3(.42,.27,.09)*mix(.6,1.1,fbm(p*60.)); rug=.24; ao=1.; som=1.; }
    vec3 L=LP-vec3(p,metal*R); float d2=dot(L,L); L=normalize(L); vec3 H=normalize(L+vec3(0,0,1));
    float ch=1.+.10*sin(t*5.3)*sin(t*2.1);
    vec3 lz=vec3(1.,.66,.34)*2.1*ch/(1.+d2*9.);
    vec3 c=alb*(.10*ao+lz*max(dot(N,L),0.)*ao*som)+lz*som*pow(max(dot(N,H),0.),mix(140.,8.,rug))*(1.-rug)*mix(.10,1.4,metal);
    c+=vec3(1.,.62,.25)*fresta*(.5*exp(-(1.-uv.y)*26.)+.35*exp(-(1.-uv.x)*asp*40.));
    c=pow(clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.),vec3(1./2.2));
    cor=vec4(c+(hash(uv*vec2(733.,911.)+fract(t))-.5)*.035,1.);
  }`;
  function porta(folha) {
    try {
      const tela = document.createElement("canvas"), gl = tela.getContext("webgl2", { alpha: false, antialias: false });
      if (!gl) return null;
      const pr = programa(gl, VERT, PORTA);
      gl.bindVertexArray(gl.createVertexArray());
      const dpr = Math.min(devicePixelRatio || 1, 2);
      tela.width = folha.clientWidth * dpr; tela.height = folha.clientHeight * dpr;
      tela.className = "porta-madeira"; tela.setAttribute("aria-hidden", "true");
      folha.insertBefore(tela, folha.firstChild); folha.classList.add("com-luz");
      let x = .35, y = .3, tx = .35, ty = .3, fresta = 0, viva = true, mao = 0;
      const mover = (e) => { const r = folha.getBoundingClientRect(); tx = Math.min(1.4, Math.max(-.4, (e.clientX - r.left) / r.width)); ty = Math.min(1.3, Math.max(-.3, (e.clientY - r.top) / r.height)); mao = 1; };
      window.addEventListener("pointermove", mover);
      const q = (ms) => {
        if (!viva) return;
        const t = CALMO ? 0 : ms / 1000;
        if (!mao) { tx = .5 + .3 * Math.sin(t * .6); ty = .4 + .18 * Math.sin(t * .43); }
        x += (tx - x) * .07; y += (ty - y) * .07;
        gl.viewport(0, 0, tela.width, tela.height);
        pr.usar({ t, asp: tela.width / tela.height, luz: [x, y], fresta });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        requestAnimationFrame(q);
      };
      requestAnimationFrame(q);
      tela.addEventListener("webglcontextlost", () => { viva = false; tela.remove(); folha.classList.remove("com-luz"); });
      return {
        fresta(v) { fresta = v; },
        fim() { viva = false; window.removeEventListener("pointermove", mover); const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
      };
    } catch (e) { console.warn("Luz: porta comum.", e); return null; }
  }

  return { montar, porta, diagnostico };
})();
