// Estilos de los menús (U-01). Los colores y las piezas comunes están en `theme.ts`.
import homeImg from './img/home.webp';

export const LOBBY_CSS = `
.menu{position:fixed;inset:0;z-index:20;overflow:hidden;background:var(--dark) url("${homeImg}") 62% 50%/cover no-repeat}
.menu::before{content:"";position:absolute;inset:0;background:linear-gradient(rgba(14,16,18,.74),rgba(14,16,18,.9));-webkit-backdrop-filter:blur(10px) saturate(.8);backdrop-filter:blur(10px) saturate(.8)}
.menu>*{z-index:1}
.menu.home::before{background:linear-gradient(90deg,rgba(14,16,18,.94),rgba(14,16,18,.8) max(28%,250px),rgba(14,16,18,0) max(62%,520px));-webkit-backdrop-filter:none;backdrop-filter:none}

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
.ui-card{position:relative;display:block;overflow:hidden;border-radius:14px;background:var(--dark);box-shadow:0 0 0 1px var(--line);cursor:pointer;touch-action:manipulation}
.ui-card img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;opacity:.62;transition:opacity .15s}
.ui-card .name{position:absolute;left:0;right:0;bottom:0;padding:26px 14px 9px;background:linear-gradient(transparent,rgba(10,12,14,.88));color:var(--cream);font:italic 800 clamp(20px,3.6vh,30px)/1.05 var(--font);text-transform:uppercase}
.ui-card .mark{position:absolute;top:10px;right:10px;width:30px;height:30px;display:none;place-items:center;border-radius:50%;background:var(--accent);color:var(--ink)}
.ui-card .mark svg{width:17px;height:17px}
.ui-card.on{outline:3px solid var(--cream);outline-offset:3px}
.ui-card.on img{opacity:1}
.ui-card.on .mark{display:grid}
.ui-card:has(input:focus-visible){outline:3px solid var(--accent);outline-offset:3px}
@media(hover:hover){.ui-card:hover img{opacity:.9}}
.races{display:grid;gap:10px}
.ui .races li{display:flex;align-items:center;gap:14px;font:italic 800 24px/1 var(--font);text-transform:uppercase}
.races li>span{flex:none;width:.8em;color:var(--mute);font-size:34px}
.races img{width:112px;aspect-ratio:16/9;object-fit:cover;border-radius:8px}

.home-box{flex:1 0 auto;display:flex;flex-direction:column;justify-content:center;gap:clamp(8px,2.4vh,18px);width:max(28vw,280px);max-width:100%}
.home-box .ui-btn{min-height:clamp(46px,8.6vh,64px);font-size:clamp(22px,4vh,30px);text-align:left;padding-left:22px}
.ui .logo{display:flex;align-items:center;font:italic 800 clamp(70px,20vh,170px)/.8 var(--font);color:var(--cream);text-transform:uppercase;margin:0 0 .12em}
.logo b{font-weight:800}
.logo svg{height:.8em;margin:0 .02em 0 .03em;overflow:visible}

.mid{flex:1 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(12px,3.4vh,26px);width:100%;max-width:600px;margin:0 auto;text-align:center}
.mid .ui-field{width:100%;max-width:360px;text-align:left}
.mid .ui-row{justify-content:center;width:100%}
.mid .ui-row .ui-btn{flex:0 1 auto;min-width:min(190px,100%)}
.ui .code-in{height:64px;text-align:center;text-transform:uppercase;letter-spacing:.2em;font:italic 800 40px var(--font)}
.wait{display:flex;gap:10px}
.wait i{width:14px;height:14px;border-radius:50%;background:var(--cream);animation:wait 1s infinite ease-in-out}
.wait i:nth-child(2){animation-delay:.15s}.wait i:nth-child(3){animation-delay:.3s}
@keyframes wait{0%,60%,100%{opacity:.25}30%{opacity:1}}

.room{align-items:start}
.codebox{display:flex;flex-wrap:wrap;align-items:center;gap:8px 26px}
.code{font:italic 800 clamp(44px,11vh,84px)/.95 var(--font);letter-spacing:.08em;color:var(--cream);user-select:text;-webkit-user-select:text}
.places{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 14px}
.places li{display:flex;align-items:center;gap:10px;min-width:0;height:clamp(40px,7.6vh,54px);padding-right:8px;overflow:hidden;border-radius:10px;background:rgba(245,242,236,.08)}
.places .chip{align-self:stretch;flex:none;width:34px;display:grid;place-items:center;color:var(--ink);font:italic 800 21px/1 var(--font)}
.places .who{min-width:0;line-height:1.05}
.places .who>*{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.places .who small{color:var(--mute);font:600 13px/1.1 var(--font);text-transform:uppercase;letter-spacing:.06em}
.places .me{outline:2px solid var(--cream);outline-offset:-2px;background:rgba(245,242,236,.17)}
.places .free{background:none;border:1.5px dashed var(--line);color:#9b9c9e}
.places .free .chip{color:#9b9c9e}
.guest{align-items:flex-start;padding:clamp(12px,3.4vh,28px);justify-content:center}

@media(max-height:480px){
  .bar .ui-title{font-size:28px}
  .cols{grid-template-columns:minmax(0,.84fr) minmax(0,1fr);gap:16px;padding-top:8px}
  .col{gap:7px}
  .opt{grid-template-columns:minmax(0,5.3em) minmax(0,1fr);gap:4px 8px}
  .scr{padding-top:calc(8px + var(--st));padding-bottom:calc(10px + var(--sb))}
  .menu-gear{top:calc(8px + var(--st))}
  .go{min-height:48px;font-size:25px}
  .solo .cards{grid-template-columns:1fr}
  .solo .ui-card img{aspect-ratio:auto;height:max(76px,calc(50vh - 66px))}
  .room .cards{gap:10px}
  .room .ui-card img{aspect-ratio:auto;height:32px}
  .room .ui-card .name{font-size:16px;padding:8px 8px 5px}
  .room .ui-card .mark{top:6px;right:6px;width:20px;height:20px}.room .ui-card .mark svg{width:12px;height:12px}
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
  .ui .code-in{height:54px;font-size:34px}
  .mid .ui-title{font-size:28px}
}
@media(max-width:700px) and (orientation:portrait){
  .cols{grid-template-columns:minmax(0,1fr);align-items:start;align-content:start}
  .menu.home::before{background:linear-gradient(rgba(14,16,18,0) 18%,rgba(14,16,18,.92) 58%)}
  .home-box{width:100%;justify-content:flex-end;padding-bottom:3vh}
  .ui .logo{font-size:30vw}
  .bar .ui-title{font-size:30px}
  .ui-card .name{font-size:18px;padding:20px 10px 7px}
}
`;
