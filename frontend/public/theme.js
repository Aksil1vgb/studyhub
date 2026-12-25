(function () {
  var choice = null
  try {
    choice = localStorage.getItem('studyhub-theme')
  } catch (e) {
    /* stockage indisponible : thème du système */
  }
  var dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
})()
