// ==========================================
// 1. ตั้งค่าการเชื่อมต่อ Supabase
// ==========================================
const SUPABASE_URL = 'https://gmvjqvyliiutemmihssx.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_KAjNXObsbmzc66SOfCbBOg_eBrT8uCl';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let allActivities = [];
let currentView = 'card';

function showAlert(elementId, message, type = 'error') {
  const box = document.getElementById(elementId);
  if (!box) return;
  box.textContent = message;
  box.className = `alert-box ${type}`;
  box.classList.remove('hidden');
}

function hideAlert(elementId) {
  const box = document.getElementById(elementId);
  if (!box) return;
  box.classList.add('hidden');
}

// ==========================================
// 2. หน้า index.html (เข้าสู่ระบบ / ลงทะเบียน)
// ==========================================
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');

if (loginForm) {
  // ถ้าล็อกอินค้างไว้อยู่แล้ว ให้พาไปหน้า calendar.html อัตโนมัติ
  supabaseClient.auth.getSession().then(({ data: { session } }) => {
    if (session) {
      window.location.href = 'calendar.html';
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('alert-box');

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('btn-login');

    btn.disabled = true;
    btn.textContent = 'กำลังเข้าสู่ระบบ...';

    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });

    if (error) {
      showAlert('alert-box', `เข้าสู่ระบบไม่สำเร็จ: ${error.message}`, 'error');
      btn.disabled = false;
      btn.textContent = 'เข้าสู่ระบบ';
      return;
    }

    window.location.href = 'calendar.html';
  });
}

if (registerForm) {
  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('alert-box');

    const userCode = document.getElementById('reg-code').value.trim();
    const fullName = document.getElementById('reg-fullname').value.trim();
    const department = document.getElementById('reg-department').value;
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const btn = document.getElementById('btn-register');

    btn.disabled = true;
    btn.textContent = 'กำลังลงทะเบียน...';

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          user_code: userCode,
          full_name: fullName,
          department: department,
        },
      },
    });

    if (error) {
      showAlert('alert-box', `ลงทะเบียนไม่สำเร็จ: ${error.message}`, 'error');
      btn.disabled = false;
      btn.textContent = 'สมัครสมาชิกและเข้าใช้งาน';
      return;
    }

    if (data.user && data.session) {
      await syncUserProfile(data.user);
      showAlert('alert-box', 'ลงทะเบียนสำเร็จ กำลังพาไปยังปฏิทินกิจกรรม...', 'success');
      setTimeout(() => {
        window.location.href = 'calendar.html';
      }, 600);
    } else {
      showAlert(
        'alert-box',
        'ลงทะเบียนสำเร็จแล้ว กรุณาปิด Confirm email ใน Supabase หรือยืนยันอีเมลก่อนเข้าสู่ระบบ',
        'success'
      );
      btn.disabled = false;
      btn.textContent = 'สมัครสมาชิกและเข้าใช้งาน';
    }
  });
}

// ฟังก์ชันซิงก์ข้อมูลผู้ใช้ลงตาราง public.users ให้อัตโนมัติ
async function syncUserProfile(user) {
  if (!user) return;
  const meta = user.user_metadata || {};

  const { data: existing } = await supabaseClient
    .from('users')
    .select('id')
    .eq('id', user.id)
    .maybeSingle();

  if (!existing) {
    await supabaseClient.from('users').insert({
      id: user.id,
      user_code: meta.user_code || '-',
      full_name: meta.full_name || user.email,
      department: meta.department || 'ทั่วไป',
      email: user.email,
    });
  }
}

// ==========================================
// 3. หน้า calendar.html (Auth Guard + CRUD)
// ==========================================
const activitiesListEl = document.getElementById('activities-list');

if (activitiesListEl) {
  initCalendarPage();
}

async function initCalendarPage() {
  const { data: { session } } = await supabaseClient.auth.getSession();

  // ป้องกันการเข้าหน้าปฏิทินโดยไม่ล็อกอิน
  if (!session) {
    window.location.href = 'index.html';
    return;
  }

  const user = session.user;
  await syncUserProfile(user);

  const meta = user.user_metadata || {};
  const displayName = meta.full_name || user.email;
  const displayDept = meta.department ? ` | ${meta.department}` : '';

  const userInfoEl = document.getElementById('current-user-info');
  if (userInfoEl) {
    userInfoEl.textContent = `👤 ${displayName}${displayDept}`;
  }

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
  });

  document.getElementById('search-input').addEventListener('input', renderActivities);
  document.getElementById('status-filter').addEventListener('change', renderActivities);

  setupActivityModal(user.id);
  await fetchActivities();
}

window.switchView = function (mode) {
  currentView = mode;
  document.getElementById('view-card-btn').classList.toggle('active', mode === 'card');
  document.getElementById('view-table-btn').classList.toggle('active', mode === 'table');
  renderActivities();
};

async function fetchActivities() {
  hideAlert('cal-alert');
  activitiesListEl.innerHTML = '<p>กำลังโหลดข้อมูลกิจกรรม...</p>';

  const { data, error } = await supabaseClient
    .from('activities')
    .select('*')
    .order('activity_date', { ascending: true });

  if (error) {
    showAlert('cal-alert', `ดึงข้อมูลกิจกรรมไม่สำเร็จ: ${error.message}`, 'error');
    activitiesListEl.innerHTML = '';
    return;
  }

  allActivities = data || [];
  updateStats();
  renderActivities();
}

function updateStats() {
  const total = allActivities.length;
  const done = allActivities.filter((a) => a.status === 'เสร็จสิ้นแล้ว').length;
  const upcoming = total - done;

  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-upcoming').textContent = upcoming;
  document.getElementById('stat-done').textContent = done;
}

function renderActivities() {
  const keyword = (document.getElementById('search-input')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('status-filter')?.value || 'ALL';

  const filtered = allActivities.filter((item) => {
    const matchStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const matchText =
      !keyword ||
      item.activity_name.toLowerCase().includes(keyword) ||
      item.location.toLowerCase().includes(keyword) ||
      item.description.toLowerCase().includes(keyword);
    return matchStatus && matchText;
  });

  if (filtered.length === 0) {
    activitiesListEl.className = 'activity-grid';
    activitiesListEl.innerHTML = '<p>ไม่พบข้อมูลกิจกรรมตามเงื่อนไขที่เลือก</p>';
    return;
  }

  if (currentView === 'table') {
    activitiesListEl.className = 'table-wrap';
    activitiesListEl.innerHTML = `
      <table class="cal-table">
        <thead>
          <tr>
            <th>วันที่จัดกิจกรรม</th>
            <th>ชื่อกิจกรรม</th>
            <th>สถานที่</th>
            <th>สถานะ</th>
            <th>จัดการ</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((item) => {
              const isDone = item.status === 'เสร็จสิ้นแล้ว';
              const badgeClass = isDone ? 'status-done' : 'status-upcoming';
              return `
                <tr>
                  <td><strong>${item.activity_date}</strong></td>
                  <td>
                    <div><strong>${escapeHtml(item.activity_name)}</strong></div>
                    <div style="font-size:0.8rem;color:#64748b;">${escapeHtml(item.description)}</div>
                  </td>
                  <td>${escapeHtml(item.location)}</td>
                  <td><span class="status-badge ${badgeClass}">${item.status || 'กำลังจะจัดขึ้น'}</span></td>
                  <td>
                    <button type="button" class="btn-sm" onclick="editActivity('${item.id}')">แก้ไข</button>
                    <button type="button" class="btn-sm danger" onclick="deleteActivity('${item.id}')">ลบ</button>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    `;
    return;
  }

  activitiesListEl.className = 'activity-grid';
  activitiesListEl.innerHTML = filtered
    .map((item) => {
      const isDone = item.status === 'เสร็จสิ้นแล้ว';
      const badgeClass = isDone ? 'status-done' : 'status-upcoming';

      return `
        <article class="activity-card">
          <div>
            <div class="card-top">
              <span class="activity-date">📅 ${item.activity_date}</span>
              <span class="status-badge ${badgeClass}">${item.status || 'กำลังจะจัดขึ้น'}</span>
            </div>
            <h3 class="activity-title">${escapeHtml(item.activity_name)}</h3>
            <p class="activity-location">📍 ${escapeHtml(item.location)}</p>
            <p class="activity-desc">${escapeHtml(item.description)}</p>
          </div>
          <div class="card-actions">
            <button type="button" class="btn-sm" onclick="editActivity('${item.id}')">แก้ไข</button>
            <button type="button" class="btn-sm danger" onclick="deleteActivity('${item.id}')">ลบ</button>
          </div>
        </article>
      `;
    })
    .join('');
}

function setupActivityModal(userId) {
  const modal = document.getElementById('activity-modal');
  const form = document.getElementById('activity-form');
  const openBtn = document.getElementById('btn-open-modal');
  const closeBtn = document.getElementById('btn-close-modal');

  openBtn.addEventListener('click', () => {
    document.getElementById('modal-title').textContent = 'เพิ่มกิจกรรมใหม่';
    form.reset();
    document.getElementById('activity-id').value = '';
    modal.classList.remove('hidden');
  });

  closeBtn.addEventListener('click', () => {
    modal.classList.add('hidden');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('cal-alert');

    const id = document.getElementById('activity-id').value;
    const payload = {
      activity_name: document.getElementById('activity-name').value.trim(),
      activity_date: document.getElementById('activity-date').value,
      location: document.getElementById('activity-location').value.trim(),
      status: document.getElementById('activity-status').value,
      description: document.getElementById('activity-description').value.trim(),
    };

    const saveBtn = document.getElementById('btn-save-activity');
    saveBtn.disabled = true;
    saveBtn.textContent = 'กำลังบันทึก...';

    let result;
    if (id) {
      result = await supabaseClient.from('activities').update(payload).eq('id', id);
    } else {
      result = await supabaseClient.from('activities').insert({ ...payload, created_by: userId });
    }

    saveBtn.disabled = false;
    saveBtn.textContent = 'บันทึกกิจกรรม';

    if (result.error) {
      showAlert('cal-alert', `บันทึกข้อมูลไม่สำเร็จ: ${result.error.message}`, 'error');
      return;
    }

    modal.classList.add('hidden');
    await fetchActivities();
    showAlert('cal-alert', 'บันทึกข้อมูลกิจกรรมเรียบร้อยแล้ว', 'success');
  });
}

window.editActivity = function (id) {
  const target = allActivities.find((item) => item.id === id);
  if (!target) return;

  document.getElementById('modal-title').textContent = 'แก้ไขข้อมูลกิจกรรม';
  document.getElementById('activity-id').value = target.id;
  document.getElementById('activity-name').value = target.activity_name;
  document.getElementById('activity-date').value = target.activity_date;
  document.getElementById('activity-location').value = target.location;
  document.getElementById('activity-status').value = target.status || 'กำลังจะจัดขึ้น';
  document.getElementById('activity-description').value = target.description;
  document.getElementById('activity-modal').classList.remove('hidden');
};

window.deleteActivity = async function (id) {
  if (!confirm('ยืนยันการลบกิจกรรมนี้ใช่หรือไม่?')) return;
  hideAlert('cal-alert');

  const { error } = await supabaseClient.from('activities').delete().eq('id', id);
  if (error) {
    showAlert('cal-alert', `ลบกิจกรรมไม่สำเร็จ: ${error.message}`, 'error');
    return;
  }

  await fetchActivities();
  showAlert('cal-alert', 'ลบกิจกรรมเรียบร้อยแล้ว', 'success');
};

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}