const form = document.getElementById('form');
const error = document.getElementById('error');

async function send(path) {
  error.textContent = '';
  try {
    const response = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: form.email.value,
        password: form.password.value,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      error.textContent = [].concat(data.message).join(', ');
      return;
    }
    localStorage.setItem('token', data.accessToken);
    location.href = 'home.html';
  } catch {
    error.textContent = 'Server unreachable';
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  send('login');
});

document.getElementById('register').addEventListener('click', () => {
  if (form.reportValidity()) send('register');
});
