// Keep the native install event available across the gate and Settings.
let promptEvent,installed=false;
const standalone=matchMedia('(display-mode: standalone)');
function update(){
  for(const section of document.querySelectorAll('.install-app')){
    section.hidden=installed||standalone.matches||!!navigator.standalone;
    const button=section.querySelector('button');
    button.textContent=promptEvent?'Install Daybook':'How to install Daybook';
    button.onclick=async()=>{
      const help=section.querySelector('p');
      if(!promptEvent){help.hidden=!help.hidden;return;}
      const event=promptEvent;
      promptEvent=null;
      try{
        await event.prompt();
        const choice=await event.userChoice;
        if(choice?.outcome==='accepted')installed=true;
      }catch{help.hidden=false;}
      update();
    };
  }
}
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault();promptEvent=e;update();
});
window.addEventListener('appinstalled',()=>{installed=true;promptEvent=null;update();});
standalone.addEventListener('change',update);
export function installControl(parent){
  if(!parent)return;
  parent.append(document.getElementById('install-info').content.cloneNode(true));
  const ua=navigator.userAgent;
  const hint=parent.querySelector('.install-app p');
  if(/iPhone|iPod|iPad/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)){
    hint.textContent='In Safari, tap Share → Add to Home Screen, then tap Add.';
    hint.hidden=false;
  }else if(/Android/.test(ua)){
    hint.textContent='In Chrome, open the menu and choose Add to Home screen → Install.';
  }else if(/Mac/.test(ua)){
    hint.textContent='Open this page in Safari and choose File → Add to Dock. In Chrome, choose Install Daybook in the address bar.';
  }else if(/Chrome/.test(ua)&&!/Edg\//.test(ua)){
    hint.textContent='In Chrome, click the install icon in the address bar or open the menu and choose Cast, save and share → Install page as app.';
  }
  update();
}
