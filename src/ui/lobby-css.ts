// Estilos de los menús (U-01). Los colores y las piezas comunes están en `theme.ts`.
import homeImg from './img/home.webp';

export const LOBBY_CSS = `
.menu{position:fixed;inset:0;z-index:20;overflow:hidden;background:var(--dark) url("${homeImg}") 62% 50%/cover no-repeat}
.menu::before{content:"";position:absolute;inset:0;background:linear-gradient(rgba(27,24,21,.74),rgba(27,24,21,.92))}
.menu::after{content:"";position:absolute;inset:0;background:var(--dots);-webkit-mask-image:linear-gradient(115deg,#000,transparent 45%);mask-image:linear-gradient(115deg,#000,transparent 45%);opacity:.75}
.menu>*{z-index:1}
.menu-band{position:absolute;left:-10%;right:-10%;top:82%;height:60%;background:var(--ink);border-top:clamp(4px,1.2vh,9px) solid var(--amber);transform:rotate(-4deg)}
.menu.home::before{background:linear-gradient(100deg,rgba(20,17,15,.55) 20%,transparent 62%)}
.menu.home::after{opacity:1;-webkit-mask-image:linear-gradient(100deg,#000 10%,transparent 52%);mask-image:linear-gradient(100deg,#000 10%,transparent 52%)}
.menu.home .menu-band{left:-30%;right:auto;top:-10%;width:calc(30% + max(30vw,300px) + 10vh);height:120%;border-top:0;border-right:clamp(6px,1.6vh,12px) solid var(--amber);transform:skewX(-10deg);background:rgba(20,17,15,.86)}

.scr{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;display:flex;flex-direction:column;outline:none;
  padding:calc(14px + var(--st)) calc(clamp(14px,4vw,64px) + var(--sr)) calc(20px + var(--sb)) calc(clamp(14px,4vw,64px) + var(--sl))}
.bar{display:flex;align-items:center;gap:16px;flex:none;min-height:44px;margin-right:calc(122px - clamp(14px,4vw,64px))}
.bar .ui-title{min-width:0;overflow-wrap:anywhere}
.menu-gear{position:absolute;top:calc(12px + var(--st));right:calc(68px + var(--sr))}
.cols{flex:1 0 auto;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:clamp(14px,3vw,48px);align-items:center;width:100%;max-width:1240px;margin:0 auto;padding-top:12px}
.col{display:flex;flex-direction:column;gap:clamp(9px,2.6vh,22px);min-width:0}
.opt{display:grid;grid-template-columns:minmax(0,6.6em) minmax(0,1fr);align-items:center;gap:6px 12px}
.go{min-height:64px;font-size:32px}

.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(12px,2vw,24px)}
.ui-card{position:relative;display:block;overflow:hidden;border:4px solid var(--ink);outline:2px solid var(--cream);background:var(--dark);cursor:pointer;touch-action:manipulation}
.ui-card img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;opacity:.62;transition:opacity .15s}
.ui-card .name{position:absolute;left:0;bottom:0;max-width:100%;padding:4px 20px 5px 12px;background:var(--ink);color:var(--cream);font:italic 800 clamp(20px,3.6vh,30px)/1.05 var(--font);text-transform:uppercase;clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%)}
.ui-card .mark{position:absolute;top:0;right:0;width:46px;height:40px;display:none;place-items:center;background:var(--orange);color:var(--ink);clip-path:polygon(0 0,100% 0,100% 100%,10px 100%)}
.ui-card .mark svg{width:26px;height:26px}
.ui-card.on{outline:5px solid var(--orange)}
.ui-card.on img{opacity:1}
.ui-card.on .mark{display:grid}
.ui-card.on .name{background:var(--orange);color:var(--ink)}
.ui-card:has(input:focus-visible){outline:5px solid var(--cream);outline-offset:3px}
@media(hover:hover){.ui-card:hover img{opacity:.9}}
.races{display:grid;gap:10px}
.ui .races li{display:flex;align-items:center;gap:14px;font:italic 800 24px/1 var(--font);text-transform:uppercase}
.races li>span{flex:none;width:.8em;color:var(--amber);font-size:34px}
.races img{width:112px;aspect-ratio:16/9;object-fit:cover;border:3px solid var(--ink);outline:2px solid var(--cream)}

.home-box{flex:1 0 auto;display:flex;flex-direction:column;justify-content:center;gap:clamp(8px,2.4vh,18px);width:max(28vw,280px);max-width:100%}
.home-box .ui-btn{min-height:clamp(46px,8.6vh,64px);font-size:clamp(22px,4vh,30px);text-align:left;padding-left:28px}
.ui .logo{display:flex;align-items:center;font:italic 800 clamp(74px,23vh,190px)/.8 var(--font);color:var(--orange);text-transform:uppercase;margin:0 0 .06em}
.logo b{font-weight:800;-webkit-text-stroke:.1em var(--ink);paint-order:stroke fill;filter:drop-shadow(.02em 0 0 var(--cream)) drop-shadow(-.02em 0 0 var(--cream)) drop-shadow(0 .02em 0 var(--cream)) drop-shadow(0 -.02em 0 var(--cream))}
.logo svg{height:.8em;margin:0 .02em 0 .03em;overflow:visible}

.mid{flex:1 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(12px,3.4vh,26px);width:100%;max-width:600px;margin:0 auto;text-align:center}
.mid .ui-field{width:100%;max-width:360px;text-align:left}
.mid .ui-row{justify-content:center;width:100%}
.mid .ui-row .ui-btn{flex:0 1 auto;min-width:min(190px,100%)}
.ui .code-in{height:64px;text-align:center;text-transform:uppercase;letter-spacing:.2em;font:italic 800 40px var(--font)}
.wait{display:flex;gap:9px;transform:skewX(-18deg)}
.wait i{width:22px;height:22px;border:3px solid var(--ink);outline:2px solid var(--cream);background:var(--orange);animation:wait 1s infinite ease-in-out}
.wait i:nth-child(2){animation-delay:.15s}.wait i:nth-child(3){animation-delay:.3s}
@keyframes wait{0%,60%,100%{background:var(--grey)}30%{background:var(--orange)}}

.room{align-items:start}
.codebox{display:flex;flex-wrap:wrap;align-items:center;gap:8px 26px}
.code{font:italic 800 clamp(44px,11vh,84px)/.95 var(--font);letter-spacing:.08em;color:var(--orange);-webkit-text-stroke:.09em var(--ink);paint-order:stroke fill;text-shadow:.04em .05em 0 var(--ink);user-select:text;-webkit-user-select:text}
.places{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 14px}
.places li{display:flex;align-items:center;gap:10px;min-width:0;height:clamp(40px,7.6vh,54px);padding-right:8px;background:var(--dark);border:3px solid var(--ink);outline:2px solid #a89f90}
.places .chip{align-self:stretch;flex:none;width:34px;display:grid;place-items:center;border-right:3px solid var(--ink);color:var(--ink);font:italic 800 21px/1 var(--font)}
.places .who{min-width:0;line-height:1.05}
.places .who>*{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.places .who small{color:var(--amber);font:italic 800 14px/1.1 var(--font);text-transform:uppercase;letter-spacing:.04em}
.places .me{outline:3px solid var(--cream);background:var(--grey)}
.places .free{background:none;border-style:dashed;border-color:#6d655b;outline:0;color:#b3aa9c}
.places .free .chip{border-right-style:dashed;border-color:#6d655b;color:#b3aa9c}
.guest{align-items:flex-start;padding:clamp(12px,3.4vh,28px);justify-content:center}

@media(max-height:480px){
  .bar .ui-title{font-size:28px}
  .cols{grid-template-columns:minmax(0,.84fr) minmax(0,1fr);gap:16px;padding-top:8px}
  .col{gap:7px}
  .opt{grid-template-columns:minmax(0,5.3em) minmax(0,1fr);gap:4px 8px}
  .scr{padding-top:calc(8px + var(--st));padding-bottom:calc(10px + var(--sb))}
  .menu-gear{top:calc(8px + var(--st))}
  .menu:not(.home) .menu-band{top:94%}
  .go{min-height:48px;font-size:25px}
  .solo .cards{grid-template-columns:1fr}
  .solo .ui-card img{aspect-ratio:auto;height:max(76px,calc(50vh - 66px))}
  .room .cards{gap:10px}
  .room .ui-card img{aspect-ratio:auto;height:32px}
  .room .ui-card .name{font-size:16px;padding:3px 14px 3px 8px}
  .room .ui-card .mark{width:30px;height:24px}.room .ui-card .mark svg{width:16px;height:16px}
  .races{gap:6px}.ui .races li{font-size:19px}.races li>span{font-size:25px}.races img{width:70px}
  .room .races{grid-template-columns:1fr 1fr}.room .races img{display:none}.ui .room .races li{font-size:16px;gap:6px}
  .code{font-size:33px;letter-spacing:.04em}
  .room .col{gap:4px}.room .opt{row-gap:2px}.room .opt{grid-template-columns:minmax(0,4.7em) minmax(0,1fr)}.room .ui-seg span{padding:0 6px;letter-spacing:0}
  .codebox .ui-btn{font-size:16px;padding:3px 10px;min-height:44px}
  .codebox{gap:4px 12px}
  .cols.room{grid-template-columns:minmax(0,.94fr) minmax(0,1fr)}
  .places{gap:7px 9px}
  .places li{gap:6px;height:auto;min-height:40px;padding:0 4px 0 0}.places .chip{width:24px;font-size:17px}
  .places .who{font-size:15px;line-height:.95;letter-spacing:0}.places .who>span{white-space:normal;overflow-wrap:anywhere}.places .who small{font-size:12px}
  .room .go{min-height:44px;position:sticky;bottom:0;z-index:2}
  .room .col>.ui-label{display:none}
  .menu.in-room .menu-band{display:none}
  .ui .code-in{height:54px;font-size:34px}
  .mid .ui-title{font-size:28px}
}
@media(max-width:700px) and (orientation:portrait){
  .cols{grid-template-columns:minmax(0,1fr);align-items:start;align-content:start}
  .menu.home .menu-band{left:-10%;right:-10%;top:auto;bottom:-6%;width:auto;height:66%;border-right:0;border-top:8px solid var(--amber);transform:rotate(-4deg)}
  .home-box{width:100%;justify-content:flex-end;padding-bottom:3vh}
  .ui .logo{font-size:30vw}
  .bar .ui-title{font-size:30px}
  .ui-card .name{font-size:18px;padding:3px 14px 4px 8px}
}
`;
