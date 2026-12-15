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

async function load() {
  const me = await get('/auth/me');
  text('email', me.email);
  text('id', me.id);

  const connections = await get('/connections');
  text('github', connections.some((c) => c.service === 'github') ? 'connected' : 'not connected');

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
document.getElementById('connect').addEventListener('click', () => {
  text('message', 'OAuth is not available on the backend yet');
});

load().catch((error) => text('error', error.message));
