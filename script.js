const navButtons = document.querySelectorAll('.nav-link');
const pages = document.querySelectorAll('.page');
const pageTitle = document.getElementById('pageTitle');
const sidebar = document.getElementById('sidebar');
const toast = document.getElementById('toast');

const titles = {
  overview: 'Overview', courses: 'My courses', assignments: 'Assignments',
  lectures: 'Lectures', files: 'Files', notifications: 'Notifications', settings: 'Settings'
};

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function navigate(page) {
  pages.forEach(section => section.classList.toggle('active-page', section.id === `${page}Page`));
  navButtons.forEach(button => button.classList.toggle('active', button.dataset.page === page));
  pageTitle.textContent = titles[page] || 'Overview';
  sidebar.classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

navButtons.forEach(button => button.addEventListener('click', () => navigate(button.dataset.page)));

document.querySelectorAll('[data-go]').forEach(button => {
  button.addEventListener('click', () => navigate(button.dataset.go));
});

document.getElementById('viewAssignments').addEventListener('click', () => navigate('assignments'));
document.getElementById('menuToggle').addEventListener('click', () => sidebar.classList.toggle('open'));
document.getElementById('notificationButton').addEventListener('click', () => navigate('notifications'));

document.querySelectorAll('.demo-action').forEach(button => {
  button.addEventListener('click', () => showToast('Preview only — connect your course files to enable this action.'));
});

const assignmentSearch = document.getElementById('assignmentSearch');
const assignmentFilter = document.getElementById('assignmentFilter');
function filterAssignments() {
  const query = assignmentSearch.value.toLowerCase();
  const status = assignmentFilter.value;
  document.querySelectorAll('#assignmentTable tr').forEach(row => {
    const matchesText = row.textContent.toLowerCase().includes(query);
    const matchesStatus = status === 'all' || row.dataset.status === status;
    row.style.display = matchesText && matchesStatus ? '' : 'none';
  });
}
assignmentSearch.addEventListener('input', filterAssignments);
assignmentFilter.addEventListener('change', filterAssignments);

const fileSearch = document.getElementById('fileSearch');
const fileFilter = document.getElementById('fileFilter');
function filterFiles() {
  const query = fileSearch.value.toLowerCase();
  const type = fileFilter.value;
  document.querySelectorAll('#fileList .resource-row').forEach(row => {
    row.style.display = row.textContent.toLowerCase().includes(query) &&
      (type === 'all' || row.dataset.type === type) ? '' : 'none';
  });
}
fileSearch.addEventListener('input', filterFiles);
fileFilter.addEventListener('change', filterFiles);

document.getElementById('markRead').addEventListener('click', () => {
  document.querySelectorAll('.notification-list .unread').forEach(row => row.classList.remove('unread'));
  document.querySelector('.notification-dot')?.remove();
  document.querySelector('.icon-button i')?.remove();
  showToast('All notifications marked as read.');
});
