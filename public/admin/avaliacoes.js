const client = window.supabaseClient;
const list = document.getElementById('list');
const message = document.getElementById('message');
const filter = document.getElementById('filter');
const source = document.getElementById('source');
const more = document.getElementById('load-more');
const toast = document.getElementById('toast');
const notifyButton = document.getElementById('notify');
const pageSize = 30;
let offset = 0;
let version = 0;
let products = new Map();
let toastTimer;

const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const stars = rating => '★★★★★'.slice(0, Math.round(rating)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(rating));
const date = value => value ? new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

function applyFilters(query) {
  if (source.value) query = query.eq('source', source.value);
  switch (filter.value) {
    case 'pending': return query.neq('comment', '').is('store_reply', null);
    case 'new': return query.is('admin_seen_at', null);
    case 'answered': return query.not('store_reply', 'is', null);
    case 'low': return query.lte('rating', 3);
    default: return query;
  }
}

async function count(build) {
  const { count: total, error } = await build(client.from('product_reviews').select('id', { count: 'exact', head: true }));
  return error ? '—' : String(total ?? 0);
}

async function refreshStats() {
  const [fresh, pending, total] = await Promise.all([
    count(q => q.is('admin_seen_at', null)),
    count(q => q.neq('comment', '').is('store_reply', null)),
    count(q => q),
  ]);
  document.getElementById('stat-new').textContent = fresh;
  document.getElementById('stat-pending').textContent = pending;
  document.getElementById('stat-total').textContent = total;
  document.title = (fresh !== '0' && fresh !== '—' ? `(${fresh}) ` : '') + 'Avaliações — Admin | FreoFigures';
}

function renderItem(item) {
  const card = element('article', '', 'card' + (item.admin_seen_at ? '' : ' is-new'));
  const head = element('div', '', 'head');
  const title = element('a', products.get(String(item.product_id)) || `Produto ${item.product_id}`, 'product');
  title.href = `/produto?id=${encodeURIComponent(item.product_id)}#reviews-section`;
  title.target = '_blank'; title.rel = 'noopener';
  const meta = element('span', '', 'muted');
  meta.append(element('span', stars(Number(item.rating) || 0), 'stars'), document.createTextNode(` ${item.reviewer_name || 'Cliente'} · ${date(item.created_at)}`));
  meta.append(element('span', item.source === 'shopee' ? 'Shopee' : 'Site', 'tag'));
  if (Number(item.rating) <= 3) meta.append(element('span', 'Atenção', 'tag low'));
  if (!item.admin_seen_at) meta.append(element('span', 'Nova', 'tag new'));
  head.append(title, meta);
  card.append(head);

  const comment = String(item.comment || '').trim();
  card.append(comment ? element('p', comment, 'comment') : element('p', 'Só deu a nota, sem comentário.', 'no-comment'));

  const replyBox = element('div', '', 'reply');
  const showReply = () => {
    replyBox.replaceChildren();
    if (item.store_reply) {
      replyBox.append(element('small', `Sua resposta · ${date(item.store_reply_at)}`), document.createTextNode(item.store_reply));
      replyBox.hidden = false;
    } else replyBox.hidden = true;
  };
  showReply();
  card.append(replyBox);

  const form = element('form');
  const label = element('label', item.store_reply ? 'Editar resposta' : 'Responder');
  const text = element('textarea');
  text.maxLength = 2000; text.rows = 3; text.value = item.store_reply || '';
  text.placeholder = 'Escreva sua resposta para o cliente...';
  label.append(text);
  const actions = element('div', '', 'actions');
  const save = element('button', item.store_reply ? 'Salvar resposta' : 'Publicar resposta'); save.type = 'submit';
  const remove = element('button', 'Apagar resposta', 'secondary'); remove.type = 'button'; remove.hidden = !item.store_reply;
  const seen = element('button', 'Marcar como vista', 'secondary'); seen.type = 'button'; seen.hidden = !!item.admin_seen_at;
  const status = element('span', '', 'muted'); status.setAttribute('role', 'status');
  actions.append(save, remove, seen, status);
  form.append(label, actions);
  card.append(form);

  const submit = async reply => {
    save.disabled = remove.disabled = true; status.className = 'muted'; status.textContent = 'Salvando...';
    const { data, error } = await client.rpc('reply_to_review', { p_review_id: item.id, p_reply: reply });
    save.disabled = remove.disabled = false;
    if (error) { status.className = 'error'; status.textContent = error.message || 'Não foi possível salvar.'; return; }
    Object.assign(item, data);
    text.value = item.store_reply || '';
    save.textContent = item.store_reply ? 'Salvar resposta' : 'Publicar resposta';
    label.firstChild.textContent = item.store_reply ? 'Editar resposta' : 'Responder';
    remove.hidden = !item.store_reply; seen.hidden = true;
    card.classList.remove('is-new'); card.querySelector('.tag.new')?.remove();
    showReply();
    status.className = 'ok'; status.textContent = item.store_reply ? 'Resposta publicada no site.' : 'Resposta apagada.';
    void refreshStats();
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!text.value.trim()) { status.className = 'error'; status.textContent = 'Escreva a resposta antes de publicar.'; return; }
    void submit(text.value);
  });
  remove.addEventListener('click', () => { if (confirmRemove(remove)) void submit(''); });
  seen.addEventListener('click', async () => {
    seen.disabled = true;
    const { error } = await client.rpc('mark_reviews_seen', { p_ids: [item.id] });
    if (error) { seen.disabled = false; status.className = 'error'; status.textContent = error.message; return; }
    item.admin_seen_at = new Date().toISOString();
    seen.hidden = true; card.classList.remove('is-new'); card.querySelector('.tag.new')?.remove();
    void refreshStats();
  });
  return card;
}

// Segundo clique confirma, sem caixa de diálogo do navegador.
function confirmRemove(button) {
  if (button.dataset.armed) { delete button.dataset.armed; button.textContent = 'Apagar resposta'; return true; }
  button.dataset.armed = '1'; button.textContent = 'Clique de novo para apagar';
  setTimeout(() => { if (button.dataset.armed) { delete button.dataset.armed; button.textContent = 'Apagar resposta'; } }, 4000);
  return false;
}

async function load(reset = false) {
  const request = ++version;
  if (reset) { offset = 0; list.replaceChildren(); }
  more.disabled = true;
  document.getElementById('loading').hidden = false;
  try {
    const { data, error } = await applyFilters(client.from('product_reviews').select('*'))
      .order('created_at', { ascending: false }).order('id').range(offset, offset + pageSize - 1);
    if (error) throw error;
    if (request !== version) return;
    list.append(...data.map(renderItem));
    offset += data.length;
    more.hidden = data.length < pageSize;
    if (!offset) list.append(element('p', filter.value === 'pending' ? 'Tudo respondido por aqui. 🎉' : 'Nenhuma avaliação neste filtro.', 'empty'));
  } catch {
    message.textContent = 'Não foi possível carregar as avaliações. Use Atualizar para tentar novamente.';
  } finally {
    if (request === version) { more.disabled = false; document.getElementById('loading').hidden = true; }
  }
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.frequency.value = 880; gain.gain.setValueAtTime(0.08, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.4);
  } catch { /* som é opcional */ }
}

function announce(review) {
  const name = products.get(String(review.product_id)) || `produto ${review.product_id}`;
  const body = `${stars(Number(review.rating) || 0)} em ${name}${review.comment ? ` — "${String(review.comment).slice(0, 90)}"` : ''}`;
  toast.textContent = `Nova avaliação: ${body}`; toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 10000);
  beep();
  if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
    const n = new Notification('Nova avaliação na FreoFigures', { body, tag: `review-${review.id}`, icon: '/android-chrome-192x192.png' });
    n.onclick = () => { window.focus(); n.close(); };
  }
}

function listenForNewReviews() {
  client.channel('admin-product-reviews')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'product_reviews' }, payload => {
      const review = payload.new || {};
      if (review.is_artificial) return;
      announce(review);
      void refreshStats();
      if (['new', 'pending', 'all', 'low'].includes(filter.value)) void load(true);
    })
    .subscribe();
}

function setupNotifications() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  notifyButton.hidden = false;
  notifyButton.addEventListener('click', async () => {
    const result = await Notification.requestPermission();
    notifyButton.hidden = true;
    message.textContent = result === 'granted' ? 'Notificações ativadas neste navegador.' : 'Notificações não foram permitidas.';
  });
}

async function init() {
  try {
    const { data, error } = await client.auth.getUser();
    if (error || !data?.user) { location.href = '/login.html?return=%2Fadmin%2Favaliacoes.html'; return; }
    const result = await client.from('profiles').select('is_admin').eq('id', data.user.id).single();
    if (result.error || !result.data?.is_admin) { message.textContent = 'Acesso restrito ao administrador.'; return; }
    const catalog = await client.from('products').select('id,title');
    if (!catalog.error) products = new Map(catalog.data.map(p => [String(p.id), p.title]));
    document.getElementById('controls').hidden = false;
    document.getElementById('stats').hidden = false;
    filter.addEventListener('change', () => load(true));
    source.addEventListener('change', () => load(true));
    document.getElementById('refresh').addEventListener('click', () => { void refreshStats(); void load(true); });
    document.getElementById('mark-seen').addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      const { data: unseen, error: listError } = await client.from('product_reviews').select('id').is('admin_seen_at', null);
      if (!listError && unseen.length) {
        const { error: markError } = await client.rpc('mark_reviews_seen', { p_ids: unseen.map(r => r.id) });
        message.textContent = markError ? 'Não foi possível marcar como vistas.' : `${unseen.length} avaliação(ões) marcadas como vistas.`;
      } else message.textContent = 'Nenhuma avaliação nova.';
      button.disabled = false;
      await refreshStats(); await load(true);
    });
    more.addEventListener('click', () => load());
    toast.addEventListener('click', () => { toast.hidden = true; filter.value = 'new'; void load(true); });
    setupNotifications();
    listenForNewReviews();
    await refreshStats();
    await load(true);
  } catch { message.textContent = 'Não foi possível verificar seu acesso. Recarregue a página.'; }
}
void init();
