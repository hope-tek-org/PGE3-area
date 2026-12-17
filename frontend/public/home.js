const token = localStorage.getItem('token');
if (!token) location.href = 'index.html';

function logout() {
  localStorage.removeItem('token');
  location.href = 'index.html';
}

async function get(path) {
  const response = await fetch(`/api${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    logout();
    throw new Error('Session expired');
  }
  return response.json();
}

function text(id, value) {
  document.getElementById(id).textContent = value;
}

const connected = new Set();

function tile(service) {
  const button = document.createElement('button');
  button.className = 'tile';
  button.style.backgroundColor = service.color;
  button.classList.toggle('connected', connected.has(service.name));
  button.addEventListener('click', () => {
    text('message', `OAuth for ${service.display_name} is not available on the backend yet`);
  });

  const check = document.createElement('span');
  check.className = 'check';
  check.textContent = '✓';

  const icon = document.createElement('img');
  icon.src = `/api${service.icon_url}`;
  icon.alt = '';

  const name = document.createElement('span');
  name.textContent = service.display_name;

  button.append(check, icon, name);
  return button;
}

async function loadServices() {
  const response = await fetch('/api/about.json');
  const about = await response.json();
  document
    .getElementById('services')
    .append(...about.server.services.filter((s) => s.display_name).map(tile));
}

async function load() {
  const me = await get('/auth/me');
  text('email', me.email);
  text('id', me.id);

  await loadServices();

  const workflows = await get('/workflows');
  const list = document.getElementById('workflows');
  for (const workflow of workflows) {
    const item = document.createElement('li');
    item.textContent = `${workflow.name} (${workflow.enabled ? 'enabled' : 'disabled'}) - ${workflow.definition.trigger.type}`;
    list.append(item);
  }
  if (!workflows.length) text('workflows', 'No workflow yet');
}

document.getElementById('logout').addEventListener('click', logout);
load().catch((error) => text('error', error.message));
