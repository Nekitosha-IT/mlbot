import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const SUPABASE_URL = "https://xrzincfczvqkntuanzjy.supabase.co";
const SUPABASE_KEY = "sb_publishable_05Xn88nPwm7XAudRpT8u2Q_60A5Hk8F";
const API = SUPABASE_URL + "/functions/v1/telegram-auth";
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const $ = id => document.getElementById(id);
let session = null, profile = null, adminUsers = [], maintenanceState = { enabled: false, message: "", until: "" };

async function callLicenseApi() {
  if (!session?.access_token) throw new Error("Сессия отсутствует.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/license-api", {method:"GET",headers:{"apikey":SUPABASE_KEY,"Authorization":"Bearer "+session.access_token}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.ok===false)throw new Error(result.error||"Не удалось проверить лицензию.");
  return result;
}
async function callApi(action, payload = {}, auth = false) {
  const headers = { "Content-Type": "application/json", "apikey": SUPABASE_KEY };
  if (auth && session?.access_token) headers.Authorization = "Bearer " + session.access_token;
  const response = await fetch(API, { method:"POST", headers, body:JSON.stringify({ action, ...payload }) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) throw new Error(result.error || "Ошибка сервера (" + response.status + ")");
  return result;
}
function applyMaintenanceNotice() {
  const node = $("maintenance-banner");
  if (!node) return;
  const active = maintenanceState.enabled && profile?.role !== "owner";
  node.classList.toggle("hidden", !active);
  if (active) node.textContent = "🔧 ТЕХНИЧЕСКИЕ РАБОТЫ — " + maintenanceState.message + (maintenanceState.until ? " Ориентировочное окончание: " + maintenanceState.until : "");
}
async function refreshMaintenanceStatus() {
  try {
    const result = await callApi("maintenanceStatus");
    maintenanceState = result.maintenance || maintenanceState;
    applyMaintenanceNotice();
  } catch {}
}
function message(text, error = false) {
  const node = $("auth-message");
  node.textContent = text;
  node.classList.remove("hidden","error");
  if (error) node.classList.add("error");
}
function openAuth(mode = "login") {
  $("auth-modal").classList.remove("hidden");
  setMode(mode);
}
function setMode(mode) {
  for (const [name,id] of [["login","login-form"],["register","register-form"],["reset","reset-form"],["ownerSetup","owner-setup-form"]]) $(id).classList.toggle("hidden",name !== mode);
  document.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("active", b.dataset.mode === mode));
  $("auth-title").textContent = ({login:"Вход в аккаунт",register:"Регистрация MLGameBot",reset:"Восстановление доступа",ownerSetup:"Первичная настройка владельца"})[mode];
  $("auth-message").classList.add("hidden");
}
function closeModals() {
  $("auth-modal").classList.add("hidden");
  $("account-modal").classList.add("hidden");
}
$("login-open").onclick = () => openAuth("login");
$("register-open").onclick = () => openAuth("register");
$("hero-register").onclick = () => openAuth("register");
$("account-open").onclick = openAccount;
$("maintenance-open").onclick = async () => {
  await openAccount();
  $("maintenance-admin-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
};
$("modal-close").onclick = () => $("auth-modal").classList.add("hidden");
$("owner-setup-open").onclick=()=>setMode("ownerSetup");

$("account-close").onclick = () => $("account-modal").classList.add("hidden");
$("auth-modal").onclick = e => { if (e.target === $("auth-modal")) $("auth-modal").classList.add("hidden"); };
$("account-modal").onclick = e => { if (e.target === $("account-modal")) $("account-modal").classList.add("hidden"); };
document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
window.addEventListener("hashchange", () => {
  const hash = location.hash.slice(1);
  if (hash === "register" || hash === "login") openAuth(hash);
  else if (hash === "news") document.getElementById("news").scrollIntoView({behavior:"smooth"});
});

$("login-form").onsubmit = async e => {
  e.preventDefault();
  const button = e.submitter; button.disabled = true;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email:$("login-email").value.trim().toLowerCase(),
      password:$("login-password").value
    });
    if (error) throw error;
    session = data.session;
    await loadSession();
    $("auth-modal").classList.add("hidden");
    await openAccount();
  } catch(err) { message(err.message,true); }
  finally { button.disabled = false; }
};

$("reg-send").onclick = async () => {
  const email = $("reg-email").value.trim().toLowerCase();
  const username = $("reg-username").value.trim().toLowerCase();
  const password = $("reg-password").value;
  if (!$("reg-email").checkValidity() || !/^[a-z0-9_.-]{3,32}$/.test(username) || password.length < 8 || password !== $("reg-confirm").value) {
    message("Проверь email, логин и пароль. Пароли должны совпадать, минимум 8 символов.",true); return;
  }
  const b = $("reg-send"); b.disabled = true;
  try {
    const result = await callApi("beginSignup",{email,username});
    $("reg-telegram-link").href = result.telegramUrl;
    $("reg-telegram-link").textContent = "Открыть Telegram и нажать Start ↗";
    $("reg-code-stage").classList.remove("hidden");
    message("Теперь нажми ссылку «Открыть Telegram», затем Start у бота. Вернись сюда и введи код.");
  } catch(err) { message(err.message,true); }
  finally { b.disabled = false; }
};
$("register-form").onsubmit = async e => {
  e.preventDefault();
  const b = $("reg-complete"); b.disabled = true;
  try {
    const email = $("reg-email").value.trim().toLowerCase();
    const username = $("reg-username").value.trim().toLowerCase();
    const password = $("reg-password").value;
    if (password !== $("reg-confirm").value) throw new Error("Пароли не совпадают.");
    const result = await callApi("completeSignup",{email,username,code:$("reg-code").value.trim(),password});
    const { data, error } = await supabase.auth.signInWithPassword({email,password});
    if (error) throw error;
    session = data.session;
    await loadSession();
    $("auth-modal").classList.add("hidden");
    await openAccount();
    history.replaceState(null,"",location.pathname + location.search);
  } catch(err) { message(err.message,true); }
  finally { b.disabled = false; }
};

$("reset-send").onclick = async () => {
  const email = $("reset-email").value.trim().toLowerCase();
  if (!$("reset-email").checkValidity()) { message("Введи корректный email.",true); return; }
  const b = $("reset-send"); b.disabled = true;
  try {
    await callApi("requestPasswordReset",{email});
    $("reset-code-stage").classList.remove("hidden");
    message("Если аккаунт существует и Telegram привязан, код отправлен в бот. Он действует 10 минут.");
  } catch(err) { message(err.message,true); }
  finally { b.disabled = false; }
};
$("reset-form").onsubmit = async e => {
  e.preventDefault();
  const b = $("reset-complete"); b.disabled = true;
  try {
    const email = $("reset-email").value.trim().toLowerCase();
    const password = $("reset-password").value;
    if (password !== $("reset-confirm").value) throw new Error("Пароли не совпадают.");
    await callApi("confirmPasswordReset",{email,code:$("reset-code").value.trim(),password});
    const { data, error } = await supabase.auth.signInWithPassword({email,password});
    if (error) throw error;
    session = data.session;
    await loadSession();
    $("auth-modal").classList.add("hidden");
    await openAccount();
  } catch(err) { message(err.message,true); }
  finally { b.disabled = false; }
};

async function loadSession() {
  const { data } = await supabase.auth.getSession();
  session = data.session;
  if (!session) { profile = null; updateHeader(); return; }
  const result = await callApi("account",{},true);
  profile = result.user;
  if (maintenanceState.enabled && profile.role !== "owner") {
    await supabase.auth.signOut(); session = null; profile = null; updateHeader(); applyMaintenanceNotice();
    throw new Error("🔧 Технические работы. " + maintenanceState.message + (maintenanceState.until ? " Окончание: " + maintenanceState.until : ""));
  }
  profile.telegramUsername = result.telegramUsername;
  applyMaintenanceNotice();
  profile.telegramLinked = result.linked;
  updateHeader();
}
function updateHeader() {
  $("account-open").classList.toggle("hidden",!session);
  $("login-open").classList.toggle("hidden",!!session);
  $("register-open").classList.toggle("hidden",!!session);
  $("maintenance-open").classList.toggle("hidden",!(session && profile?.role === "owner"));
}
async function openAccount() {
  $("account-modal").classList.remove("hidden");
  $("account-content").innerHTML = '<div class="skeleton"></div>';
  $("admin-area").classList.add("hidden");
  try {
    await loadSession();
    if (!profile) throw new Error("Войдите в аккаунт.");
    let licenseView='<div class="account-info">'+info("Лицензия","Не активна")+'</div>';
    try{
      const licenseData=await callLicenseApi(),lic=licenseData.license;
      if(lic&&lic.status==="active"&&licenseData.remainingDays>0){
        licenseView='<div class="account-info">'+info("Лицензия","Активна")+info("Осталось дней",String(licenseData.remainingDays))+info("Действует до",new Date(lic.expires_at).toLocaleDateString("ru-RU"))+'</div>';
      }else{
        licenseView='<div class="account-info">'+info("Лицензия","Не активна")+(lic?.status==="expired"?info("Причина","Срок действия истёк"):lic?.status==="revoked"?info("Причина","Отозвана администратором"):"")+'</div>';
      }
    }catch{licenseView='<div class="account-info">'+info("Лицензия","Не удалось проверить")+'</div>';}
    const canActivate = profile.role !== "owner" && !licenseView.includes("Активна");
    const activationPanel = canActivate
      ? '<form id="site-license-activate" class="auth-form license-activation"><h3>Активация лицензии</h3><p class="form-note">Введи лицензионный ключ, который выдал администратор. После активации можно будет войти в Windows-программу.</p><label>Лицензионный ключ<input id="site-license-key" type="text" autocomplete="off" maxlength="64" required placeholder="XXXX-XXXX-XXXX-..."></label><button class="btn btn-primary btn-full" id="site-license-submit" type="submit">Активировать лицензию</button><div id="site-license-message" class="message hidden" role="status" aria-live="polite"></div></form>'
      : "";
    $("account-content").innerHTML = '<div class="account-info">'+
      info("Email",profile.email)+info("Логин",profile.username)+info("Статус",profile.status === "active" ? "Активен":"Заблокирован")+
      info("Telegram",profile.telegramLinked ? "Привязан"+(profile.telegramUsername ? " (@"+escapeHtml(profile.telegramUsername)+")":"") : "Не привязан")+
      info("Роль",profile.role === "owner" ? "Владелец":"Пользователь")+
      info("Дата регистрации",new Date(profile.created_at).toLocaleDateString("ru-RU"))+
      '</div>'+licenseView+activationPanel+'<div class="account-actions"><button class="btn btn-outline" id="link-telegram">Привязать Telegram</button>'+(profile.role === "owner" ? "" : '<button class="btn btn-danger" id="delete-my-account">Удалить мой аккаунт</button>')+'</div>';
    const deleteMyAccount = $("delete-my-account");
    if (deleteMyAccount) deleteMyAccount.onclick = async () => {
      const email = prompt("Удаление необратимо. Чтобы продолжить, введи email своего аккаунта: " + profile.email);
      if (email === null) return;
      if (email.trim().toLowerCase() !== String(profile.email).toLowerCase()) {
        alert("Email не совпадает. Аккаунт не удалён.");
        return;
      }
      if (!confirm("Окончательно удалить аккаунт MLGameBot, лицензионную привязку и связанные данные? Это действие нельзя отменить.")) return;
      deleteMyAccount.disabled = true;
      try {
        const result = await callApi("deleteMyAccount", { confirmation: "DELETE_ACCOUNT", email }, true);
        await supabase.auth.signOut();
        session = null; profile = null; updateHeader(); closeModals();
        alert(result.message || "Аккаунт удалён.");
      } catch (err) {
        alert(err.message);
        deleteMyAccount.disabled = false;
      }
    };
    $("link-telegram").onclick = async () => {
      try {
        const r=await callApi("createLink",{},true);
        window.open(r.url,"_blank","noopener");
        $("link-telegram").textContent="Открой Telegram и нажми Start";
      } catch(err) { alert(err.message); }
    };
    if (canActivate) {
      $("site-license-activate").onsubmit = async e => {
        e.preventDefault();
        const button=$("site-license-submit"), key=$("site-license-key").value.trim(), notice=$("site-license-message");
        button.disabled=true; notice.classList.add("hidden");
        try {
          const response=await fetch(SUPABASE_URL+"/functions/v1/license-api",{method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_KEY,"Authorization":"Bearer "+session.access_token},body:JSON.stringify({action:"activate",key})});
          const result=await response.json().catch(()=>({}));
          if(!response.ok||result.ok===false)throw new Error(result.error||"Не удалось активировать лицензию.");
          notice.textContent="Лицензия успешно активирована. Теперь можно войти в Windows-программу.";
          notice.classList.remove("hidden","error");
          $("site-license-key").value="";
          await openAccount();
        } catch(err) {
          notice.textContent=err.message;notice.classList.remove("hidden");notice.classList.add("error");
        } finally {button.disabled=false;}
      };
    }
    if (profile.role === "owner") await loadAdmin();
  } catch(err) {
    $("account-content").textContent = err.message;
  }
}
function info(label,value){return '<div class="info-box"><small>'+escapeHtml(label)+'</small><b>'+escapeHtml(value||"—")+'</b></div>'}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function loadMaintenanceAdmin() {
  const result = await callAdmin("maintenance_get");
  const value = result.maintenance || {};
  $("maintenance-enabled").checked = value.enabled === true;
  $("maintenance-message").value = value.message || "Сейчас проводятся технические работы. Пожалуйста, попробуйте позже.";
  $("maintenance-until").value = value.until || "";
  $("maintenance-status").textContent = value.enabled ? "Сейчас включён режим технических работ." : "Обычный режим: вход разрешён.";
  $("maintenance-toggle-state").textContent = value.enabled ? "Включено" : "Выключено";
}
async function saveMaintenanceSettings() {
  const toggle = $("maintenance-enabled");
  const status = $("maintenance-status");
  const state = $("maintenance-toggle-state");
  toggle.disabled = true;
  try {
    const result = await callAdmin("maintenance_set", {
      enabled: toggle.checked,
      message: $("maintenance-message").value,
      until: $("maintenance-until").value
    });
    maintenanceState = result.maintenance;
    applyMaintenanceNotice();
    state.textContent = result.maintenance.enabled ? "Включено" : "Выключено";
    status.textContent = result.maintenance.enabled
      ? "Технические работы включены. Новые входы и лицензирование пользователей закрыты."
      : "Технические работы выключены. Доступ пользователей восстановлен.";
    status.classList.remove("error");
    return true;
  } catch (error) {
    status.textContent = "Не удалось сохранить: " + error.message;
    status.classList.add("error");
    return false;
  } finally { toggle.disabled = false; }
}
$("maintenance-enabled").addEventListener("change", saveMaintenanceSettings);
$("maintenance-form").onsubmit = async event => {
  event.preventDefault();
  const button = event.submitter;
  if (button) button.disabled = true;
  await saveMaintenanceSettings();
  if (button) button.disabled = false;
};

async function loadAdmin() {
  $("admin-area").classList.remove("hidden");
  try {
    await loadMaintenanceAdmin();
  } catch (error) {
    $("maintenance-status").textContent = "Не удалось загрузить состояние переключателя: " + error.message;
    $("maintenance-status").classList.add("error");
  }
  const [stats,users] = await Promise.all([
    callAdmin("stats"),callAdmin("users")
  ]);
  $("admin-stats").innerHTML='<div class="stats-line">Всего пользователей: '+stats.stats.users+' · Активных: '+stats.stats.active_users+' · Заблокированных: '+stats.stats.blocked_users+'</div>';
  adminUsers=users.users||[];
  $("admin-user-list").innerHTML=adminUsers.map(u=>{
    const lic=u.license,active=lic&&lic.status==="active"&&lic.expires_at&&new Date(lic.expires_at).getTime()>Date.now();
    const licenseText=active?"Лицензия активна до "+new Date(lic.expires_at).toLocaleDateString("ru-RU"):"Лицензия не активна";
    return '<div class="admin-user"><span>'+escapeHtml(u.username)+' · '+escapeHtml(u.email)+' · '+escapeHtml(u.status)+'<br><small>'+licenseText+'</small></span>'+(u.role==="owner"?"":'<span class="admin-user-actions"><button class="btn btn-outline" data-grant-days="'+u.id+'" data-username="'+escapeHtml(u.username)+'">Добавить дни</button><button class="btn btn-outline" data-user-id="'+u.id+'" data-status="'+(u.status==="blocked"?"active":"blocked")+'">'+(u.status==="blocked"?"Разблокировать":"Блокировать")+'</button><button class="btn btn-danger" data-delete-user="'+u.id+'" data-username="'+escapeHtml(u.username)+'">Удалить</button></span>')+'</div>';
  }).join("");
  $("admin-user-list").querySelectorAll("[data-grant-days]").forEach(b=>b.onclick=async()=>{
    const raw=prompt("Сколько дней добавить пользователю "+b.dataset.username+"?","30");if(raw===null)return;
    const days=Number(raw);if(!Number.isInteger(days)||days<1||days>3650){alert("Укажи целое число от 1 до 3650.");return;}
    b.disabled=true;try{await callAdmin("grant_user_days",{userId:b.dataset.grantDays,days});await loadAdmin();alert("Добавлено "+days+" дней пользователю "+b.dataset.username+".");}catch(err){alert(err.message)}finally{b.disabled=false}
  });
  $("admin-user-list").querySelectorAll("[data-user-id]").forEach(b=>b.onclick=async()=>{try{await callAdmin("set_user_status",{userId:b.dataset.userId,status:b.dataset.status});await loadAdmin()}catch(e){alert(e.message)}});
  $("admin-user-list").querySelectorAll("[data-delete-user]").forEach(b=>b.onclick=async()=>{
    if(prompt('Для окончательного удаления аккаунта '+b.dataset.username+' введи DELETE')!=="DELETE")return;
    try{await callAdmin("delete_user",{userId:b.dataset.deleteUser,confirmation:"DELETE"});await loadAdmin();alert("Аккаунт удалён.")}catch(e){alert(e.message)}
  });
  await refreshAdminNews();
  await refreshAdminLicenses();
}
async function callAdmin(action,payload={}) {
  if(!session?.access_token) throw new Error("Сессия администратора отсутствует.");
  const r=await fetch(SUPABASE_URL+"/functions/v1/admin-api",{
    method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_KEY,"Authorization":"Bearer "+session.access_token},
    body:JSON.stringify({action,...payload})
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok||d.ok===false) throw new Error(d.error||"Ошибка админки");
  return d;
}
async function refreshAdminNews() {
  const result=await callApi("adminNews",{},true);
  $("admin-news").innerHTML=(result.news||[]).map(n=>'<div class="admin-news-item"><b>'+escapeHtml(n.title)+'</b> · '+(n.published?"Опубликовано":"Черновик")+' <button class="btn btn-outline" data-delete-news="'+n.id+'">Удалить</button></div>').join("");
  $("admin-news").querySelectorAll("[data-delete-news]").forEach(b=>b.onclick=async()=>{
    if(!confirm("Удалить новость?")) return;
    await callApi("deleteNews",{id:b.dataset.deleteNews},true); await refreshAdminNews();
  });
}

$("license-form").onsubmit=async ev=>{
 ev.preventDefault();const b=ev.submitter;b.disabled=true;$("license-generated").classList.add("hidden");
 try{
  const r=await callAdmin("generate_licenses",{quantity:Number($("license-quantity").value),days:Number($("license-days").value),activationLimit:Number($("license-devices").value)});
  const keys=(r.generated||[]).map(x=>x.key);
  $("license-generated").innerHTML='<b>Создано токенов: '+keys.length+'</b><pre>'+keys.map(escapeHtml).join("\n")+'</pre><button type="button" class="btn btn-outline" id="copy-generated-licenses">Копировать все</button>';
  $("license-generated").classList.remove("hidden");
  $("copy-generated-licenses").onclick=async()=>{await navigator.clipboard.writeText(keys.join("\n"));alert("Токены скопированы.")};
  await refreshAdminLicenses();
 }catch(err){alert(err.message)}finally{b.disabled=false}
};
async function refreshAdminLicenses(){
 const r=await callAdmin("licenses");const items=r.licenses||[];
 $("admin-license-list").innerHTML=items.length?items.map(x=>'<div class="admin-license"><span><b>••••-'+escapeHtml(x.key_hint)+'</b> · '+escapeHtml(x.status)+' · '+Number(x.duration_days)+' дн. · '+escapeHtml(x.username||"Не активирован")+'</span>'+(x.status==="revoked"?"":'<button class="btn btn-outline" data-revoke-license="'+x.id+'">Отозвать</button>')+'</div>').join(""):'<p class="form-note">Лицензий пока нет.</p>';
 $("admin-license-list").querySelectorAll("[data-revoke-license]").forEach(b=>b.onclick=async()=>{if(!confirm("Отозвать этот лицензионный токен?"))return;try{await callAdmin("revoke_license",{licenseId:b.dataset.revokeLicense});await refreshAdminLicenses()}catch(e){alert(e.message)}});
}

$("news-form").onsubmit=async e=>{
  e.preventDefault();
  try{
    await callApi("saveNews",{title:$("news-title").value.trim(),body:$("news-body").value.trim(),published:$("news-published").checked},true);
    $("news-title").value="";$("news-body").value="";await refreshAdminNews();alert("Новость сохранена.");
  }catch(err){alert(err.message)}
};

$("owner-setup-form").onsubmit = async e => {
  e.preventDefault();
  const b=e.submitter; b.disabled=true;
  try {
    const email=$("owner-email").value.trim().toLowerCase();
    const password=$("owner-password").value;
    await callApi("bootstrapOwner",{
      email,
      setupKey:$("owner-setup-key").value,
      password
    });
    const {data,error}=await supabase.auth.signInWithPassword({email,password});
    if(error) throw error;
    session=data.session;
    await loadSession();
    $("auth-modal").classList.add("hidden");
    await openAccount();
    $("owner-setup-key").value="";
  } catch(err) { message(err.message,true); }
  finally { b.disabled=false; }
};
$("account-logout").onclick=async()=>{
  await supabase.auth.signOut();session=null;profile=null;updateHeader();$("account-modal").classList.add("hidden");
};

async function loadNews() {
  try {
    const result=await callApi("getNews");
    const list=result.news||[];
    $("news-list").innerHTML=list.length?list.map(n=>'<article class="news-card"><div class="news-date">'+new Date(n.published_at||Date.now()).toLocaleDateString("ru-RU")+'</div><h3>'+escapeHtml(n.title)+'</h3><p>'+escapeHtml(n.body)+'</p></article>').join(""):'<article class="news-card"><h3>Новости скоро появятся</h3><p>Следи за обновлениями MLGameBot.</p></article>';
  } catch {
    $("news-list").innerHTML=
      '<article class="news-card"><div class="news-date">MLGAMEBOT</div><h3>MLGameBot проходит бета-тестирование</h3><p>Проект находится в бета-тестировании. Здесь будут публиковаться новости, обновления Windows-клиента и важные объявления.</p></article>'+
      '<article class="news-card"><div class="news-date">WINDOWS CLIENT</div><h3>Клиент MLGameBot 0.4.3</h3><p>Вышла тестовая сборка Windows-клиента. Подключаем общий аккаунт, Telegram-подтверждение регистрации и восстановление доступа.</p></article>';
  }
}
async function boot() {
  try {
    if (!localStorage.getItem("mlgamebot_bot_webhook_ready")) {
      await callApi("configureBot");
      localStorage.setItem("mlgamebot_bot_webhook_ready","1");
    }
  } catch {}
  await refreshMaintenanceStatus();
  await loadNews();
  try { await loadSession(); } catch { await supabase.auth.signOut();session=null;profile=null;updateHeader();applyMaintenanceNotice(); }
  const hash=location.hash.slice(1);
  if(hash==="register"||hash==="login") openAuth(hash);
}
supabase.auth.onAuthStateChange((_event,newSession)=>{session=newSession;updateHeader();if(!newSession){profile=null;applyMaintenanceNotice()}});
boot();
setInterval(async()=>{await refreshMaintenanceStatus();if(maintenanceState.enabled&&profile&&profile.role!=="owner"){await supabase.auth.signOut();session=null;profile=null;updateHeader();applyMaintenanceNotice()}},30000);
