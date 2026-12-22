const VCARD = "assets/cho-jongho.vcf";

// GA4 이벤트 전송 헬퍼 — 라벨 문구를 보고 이벤트명을 자동 분류
function trackCardAction(key, label){
  if (typeof gtag !== "function") return;
  let eventName = "card_other";
  if (label.includes("전화")) eventName = "click_phone";
  else if (label.includes("문자")) eventName = "click_sms";
  else if (label.includes("카카오")) eventName = "click_kakao";
  else if (label.includes("이메일")) eventName = "click_email";
  else if (label.includes("지도")) eventName = "click_map";
  else if (label.includes("홈페이지")) eventName = "click_home";
  else if (label.includes("연락처 저장")) eventName = "click_vcard";
  else if (label.includes("복사")) eventName = "click_fax_copy";
  gtag('event', eventName, { event_category:'engagement', event_label:`${key}:${label}` });
}

const sheets = {
  "phone-office": {actions:[["전화하기","tel:0313429354"],["연락처 저장", VCARD]]},
  "phone-mobile": {actions:[["전화하기","tel:01063419354"],["문자 보내기","sms:01063419354"],["연락처 저장", VCARD]]},
  "fax": {actions:[["번호 복사", () => copyText("0508-118-0935")],["연락처 저장", VCARD]]},
  "email": {actions:[["이메일 보내기","mailto:tax@netax.kr"],["연락처 저장", VCARD]]},
  "address": {actions:[["네이버지도 열기","https://map.naver.com/p/search/안양시%20동안구%20시민대로%20273%20효성인텔리안%20215호"],["연락처 저장", VCARD]]}
};

const backdrop = document.getElementById("sheetBackdrop");
const actionsEl = document.getElementById("sheetActions");
const cancelEl = document.getElementById("sheetCancel");

document.querySelectorAll("[data-sheet]").forEach(btn=>{
  btn.addEventListener("click",()=>openSheet(btn.dataset.sheet));
});

function openSheet(key){
  const sheet = sheets[key];
  if(!sheet) return;
  actionsEl.innerHTML = "";
  sheet.actions.forEach(([label, action])=>{
    if(typeof action === "function"){
      const button = document.createElement("button");
      button.type="button";
      button.textContent=label;
      button.addEventListener("click", async ()=>{ trackCardAction(key, label); await action(); closeSheet(); });
      actionsEl.appendChild(button);
    }else{
      const a = document.createElement("a");
      a.textContent=label;
      a.href=action;
      if(action.startsWith("http")){ a.target="_blank"; a.rel="noopener"; }
      a.addEventListener("click",()=>{ trackCardAction(key, label); setTimeout(closeSheet,160); });
      actionsEl.appendChild(a);
    }
  });
  backdrop.hidden=false;
}
function closeSheet(){backdrop.hidden=true;actionsEl.innerHTML="";}
cancelEl.addEventListener("click",closeSheet);
backdrop.addEventListener("click",e=>{if(e.target===backdrop) closeSheet();});
async function copyText(text){
  try{ await navigator.clipboard.writeText(text); }
  catch(e){
    const ta=document.createElement("textarea"); ta.value=text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
}
// [2026.12.22] v4.0 — 맨 위 「상담 의뢰 · 고객 창구」(netax.kr), 종이명함 보기·저장·보내기. 카카오 상담 줄은 걷음.
document.getElementById("ctaHome").addEventListener("click",()=>{ if (typeof gtag==="function") gtag('event','click_home',{event_category:'engagement',event_label:'cta:상담 의뢰'}); });
(function(){
  const pv=document.getElementById("pv"), ps=document.getElementById("ps"), pn=document.getElementById("pn"), sv=document.getElementById("psave");
  const imgs=ps.querySelectorAll("img");
  let side=0;
  function setSide(i){
    side=i;
    pn.textContent=i?"뒷면 2 / 2 — 옆으로 밀면 앞면":"앞면 1 / 2 — 옆으로 밀면 뒷면";
    sv.href=imgs[i].getAttribute("src");
    sv.download="이음세무컨설팅_조종호_명함_"+(i?"뒷면":"앞면")+".jpg";
  }
  document.getElementById("paperOpen").addEventListener("click",()=>{
    pv.classList.add("on"); ps.scrollLeft=0; setSide(0);
    if (typeof gtag==="function") gtag('event','card_paper_open',{event_category:'engagement'});
  });
  ps.addEventListener("scroll",()=>{ const i=Math.round(ps.scrollLeft/ps.clientWidth); if(i!==side) setSide(i?1:0); });
  document.getElementById("pclose").addEventListener("click",()=>pv.classList.remove("on"));
  pv.addEventListener("click",e=>{ if(e.target===pv) pv.classList.remove("on"); });
  sv.addEventListener("click",()=>{ if (typeof gtag==="function") gtag('event','card_paper_save',{event_category:'engagement',event_label:side?'뒷면':'앞면'}); });
  document.getElementById("pshare").addEventListener("click", async ()=>{
    if (typeof gtag==="function") gtag('event','card_paper_share',{event_category:'engagement'});
    const url="https://card.netax.kr/", title="이음세무컨설팅 조종호 세무사";
    try{
      if (navigator.canShare){
        const files=[];
        for (const [i,img] of [...imgs].entries()){
          const b=await (await fetch(img.getAttribute("src"))).blob();
          files.push(new File([b],"이음세무컨설팅_조종호_명함_"+(i?"뒷면":"앞면")+".jpg",{type:"image/jpeg"}));
        }
        if (navigator.canShare({files})){ await navigator.share({files,title,text:title+" 명함 · "+url}); return; }
      }
      if (navigator.share){ await navigator.share({title,url}); return; }
      await copyText(url); alert("명함 주소를 복사했습니다: "+url);
    }catch(e){ /* 보내기 창을 닫은 경우 */ }
  });
})();
