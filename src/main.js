import '@fontsource-variable/cinzel/wght.css'
import '@fontsource-variable/instrument-sans/wght.css'
import { createApp } from 'vue'
import 'nprogress/nprogress.css'
import './style.css'
import App from './App.vue'
import router from './router'

createApp(App).use(router).mount('#app')
