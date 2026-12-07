// 교실 물건 세 가지: 뒤 게시판(찍은 사진), 소원 나무, TV.
// 서버에서 온 소식을 받아 3D 물건과 대화 상자를 함께 고친다.
import { LIMITS, PHOTO, WISH_COLORS, youtubeId } from './shared.js';

const $ = (id) => document.getElementById(id);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function button(text, cls, fn) {
  const b = el('button', `btn small ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

/**
 * @param send   서버로 메시지 보내기
 * @param toast  짧은 알림
 * @param me     내 상태(host를 본다)
 * @param world  buildWorld가 돌려준 것
 * @param room   지금 교실 코드를 돌려주는 함수
 */
export function setupThings({ send, toast, me, world, room }) {
  let photos = []; // { id, by, mine, img }
  let wishes = []; // { id, text, c, mine, by? }
  let tv = null;   // null | { k: 'yt', v, el } | { k: 'photo', id }
  let tvAt = 0;    // tv 소식을 받은 때(영상이 얼마나 흘렀는지 셈하는 데 쓴다)
  let playerClosed = false;
  let playerMini = false; // 재생 창을 작게 줄여 듣는 중
  let wishColor = 1;

  const photoUrl = (id) => `./api/rooms/${room()}/photos/${id}`;

  // ---------- 뒤 게시판 ----------
  function renderPhotos() {
    if (!$('photos-dialog').open) return;
    const list = $('photos-list');
    list.textContent = '';
    $('photos-empty').hidden = photos.length > 0;
    for (const p of photos) {
      const li = el('li');
      const img = el('img');
      img.src = photoUrl(p.id);
      img.alt = `${p.by} 찍은 사진`;
      img.width = PHOTO.W;
      img.height = PHOTO.H;
      const row = el('div', 'row wrap');
      row.append(el('span', 'who', p.by));
      const save = el('a', 'btn small', '저장');
      save.href = photoUrl(p.id);
      save.download = `교실사진-${p.id}.jpg`;
      row.append(save);
      if (me.host) row.append(button('TV에 띄우기', '', () => { send({ t: 'tv', photo: p.id }); toast('TV에 사진을 띄웠어요.'); }));
      if (p.mine || me.host) row.append(button('떼기', 'danger', () => send({ t: 'photo_del', id: p.id })));
      li.append(img, row);
      list.append(li);
    }
  }

  function addPhoto(p) {
    if (photos.some((x) => x.id === p.id)) return;
    const item = { ...p, img: null };
    photos.push(item);
    photos.sort((a, b) => a.id - b.id);
    const img = new Image();
    img.onload = () => {
      item.img = img;
      world.drawPhotos(photos);
      if (tv?.k === 'photo' && tv.id === item.id) world.drawTv(tv, img);
    };
    img.src = photoUrl(p.id);
    world.drawPhotos(photos);
    renderPhotos();
  }

  function removePhoto(id) {
    photos = photos.filter((p) => p.id !== id);
    world.drawPhotos(photos);
    renderPhotos();
  }

  /** 방금 찍은 화면을 3:2로 잘라 작게 줄여 게시판에 붙인다. */
  function postPhoto(src) {
    const out = document.createElement('canvas');
    out.width = PHOTO.W;
    out.height = PHOTO.H;
    const ratio = PHOTO.W / PHOTO.H;
    let sw = src.width, sh = src.height;
    if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
    out.getContext('2d').drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, PHOTO.W, PHOTO.H);
    for (const q of [0.72, 0.5, 0.3]) {
      const data = out.toDataURL('image/jpeg', q);
      if (data.length <= LIMITS.PHOTO_CHARS) return send({ t: 'photo', data });
    }
  }

  // ---------- 소원 나무 ----------
  function renderWishes() {
    world.setTags(wishes.map((w) => WISH_COLORS[w.c]));
    if (!$('wish-dialog').open) return;
    const list = $('wish-list');
    list.textContent = '';
    $('wish-empty').hidden = wishes.length > 0;
    for (const w of wishes) {
      const li = el('li');
      li.style.background = WISH_COLORS[w.c];
      li.append(el('p', 'wish-text', w.text));
      const row = el('div', 'row between');
      row.append(el('span', 'hint', w.by ? w.by : '이름 없이'));
      if (w.mine || me.host) row.append(button('떼기', '', () => send({ t: 'wish_del', id: w.id })));
      li.append(row);
      list.append(li);
    }
  }

  WISH_COLORS.forEach((c, i) => {
    const b = el('button', 'swatch');
    b.type = 'button';
    b.style.background = c;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', ['흰', '노란', '분홍', '하늘', '연두'][i] + ' 종이');
    b.setAttribute('aria-checked', String(i === wishColor));
    b.addEventListener('click', () => {
      wishColor = i;
      [...$('wish-colors').children].forEach((x, k) => x.setAttribute('aria-checked', String(k === i)));
    });
    $('wish-colors').append(b);
  });
  $('wish-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('wish-text').value.trim();
    if (!text) return;
    send({ t: 'wish', wish: { text, c: wishColor, sign: $('wish-sign').checked } });
    $('wish-text').value = '';
  });

  // ---------- TV ----------
  function closePlayer() {
    $('tv-frame').textContent = '';
    $('tv-player').hidden = true;
  }

  function openPlayer() {
    if (tv?.k !== 'yt') return;
    playerClosed = false;
    const start = tv.el + Math.round((performance.now() - tvAt) / 1000);
    const f = el('iframe');
    f.title = '교실 TV 영상';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.src = `https://www.youtube-nocookie.com/embed/${tv.v}?autoplay=1&playsinline=1&rel=0&start=${start}`;
    $('tv-frame').textContent = '';
    $('tv-frame').append(f);
    $('tv-player').hidden = false;
    showMini(playerMini);
  }

  function showMini(on) {
    playerMini = on;
    $('tv-player').classList.toggle('mini', on);
    if (on) { $('tv-player').classList.remove('big'); $('tv-size').textContent = '크게'; }
    $('tv-hide').textContent = on ? '키우기' : '작게';
    $('tv-label').textContent = on ? 'TV' : '교실 TV';
  }

  function renderTv() {
    $('tv-status').textContent = !tv ? '지금은 꺼져 있어요.' : tv.k === 'yt' ? '유튜브 영상을 틀어 두었어요.' : '게시판 사진을 띄워 두었어요.';
    $('tv-host').hidden = !me.host;
    $('tv-guest').hidden = me.host;
    $('tv-off').hidden = !tv;
    $('tv-watch').hidden = !(tv?.k === 'yt' && playerClosed);
  }

  function setTv(next) {
    tv = next;
    tvAt = performance.now();
    if (tv?.k === 'yt') {
      world.drawTv(tv, null);
      const cur = tv;
      const img = new Image();
      img.crossOrigin = 'anonymous'; // 허락 없는 그림을 3D에 올리면 화면이 깨지므로, 안 되면 그림 없이 둔다
      img.onload = () => { if (tv === cur) world.drawTv(tv, img); };
      img.src = `https://i.ytimg.com/vi/${tv.v}/hqdefault.jpg`;
      openPlayer();
    } else {
      closePlayer();
      world.drawTv(tv, tv ? photos.find((p) => p.id === tv.id)?.img || null : null);
    }
    renderTv();
  }

  $('tv-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('tv-url').value.trim();
    if (!youtubeId(url)) return toast('유튜브 영상 주소를 붙여 넣어 주세요.');
    send({ t: 'tv', url });
    $('tv-url').value = '';
    $('tv-dialog').close();
  });
  $('tv-off').addEventListener('click', () => send({ t: 'tv', off: true }));
  $('tv-watch').addEventListener('click', () => { openPlayer(); renderTv(); $('tv-dialog').close(); });
  $('tv-close').addEventListener('click', () => { playerClosed = true; closePlayer(); toast('내 화면에서만 껐어요. TV를 누르면 다시 켤 수 있어요.'); });
  $('tv-hide').addEventListener('click', () => showMini(!playerMini));
  $('tv-size').addEventListener('click', () => {
    const big = $('tv-player').classList.toggle('big');
    $('tv-size').textContent = big ? '작게' : '크게';
  });

  return {
    postPhoto,
    /** 교실 물건을 눌렀을 때 */
    open(name) {
      if (name === 'photos') { $('photos-dialog').showModal(); renderPhotos(); }
      else if (name === 'tree') { $('wish-dialog').showModal(); renderWishes(); }
      else if (name === 'tv') { renderTv(); $('tv-dialog').showModal(); }
    },
    welcome(m) {
      photos = [];
      for (const p of m.photos || []) addPhoto(p);
      world.drawPhotos(photos);
      wishes = m.wishes || [];
      renderWishes();
      setTv(m.tv || null);
    },
    /** 이 파일이 맡은 소식이면 처리하고 true를 돌려준다. */
    message(m) {
      switch (m.t) {
        case 'photo': addPhoto(m.p); if (m.p.mine) toast('찍은 사진이 뒤 게시판에 붙었어요.'); return true;
        case 'photo_del': removePhoto(m.id); return true;
        case 'wish': wishes.push(m.w); renderWishes(); return true;
        case 'wish_del': wishes = wishes.filter((w) => w.id !== m.id); renderWishes(); return true;
        case 'tv': setTv(m.tv); return true;
        case 'err':
          if (m.code === 'wish_limit') toast(`소원은 한 사람이 ${LIMITS.WISHES_EACH}개까지 매달 수 있어요.`);
          else if (m.code === 'tree_full') toast('소원 나무가 가득 찼어요.');
          else if (m.code === 'bad_link') toast('유튜브 영상 주소가 아니에요.');
          else return false;
          return true;
      }
      return false;
    },
  };
}
