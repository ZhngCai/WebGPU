import { createRouter, createWebHistory } from 'vue-router'
import { experiments } from '../experiments/catalog'
import HomeView from '../views/HomeView.vue'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: HomeView, meta: { title: 'Real-time graphics and GPU computing' } },
    { path: '/experiments', name: 'experiments', component: () => import('../views/ExperimentsView.vue'), meta: { title: 'Experiments' } },
    ...experiments.map(entry => ({
      path: `/experiments/${entry.id}`,
      name: entry.id,
      component: entry.customView
        ? () => import('../views/ShenzhenView.vue')
        : () => import('../views/ExperimentView.vue'),
      props: { entry },
      meta: { title: entry.title },
    })),
    { path: '/technology', name: 'technology', component: () => import('../views/InfoView.vue'), props: { page: 'technology' }, meta: { title: 'Technology' } },
    { path: '/about', name: 'about', component: () => import('../views/InfoView.vue'), props: { page: 'about' }, meta: { title: 'About' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(to, from, saved) {
    return saved ?? { top: 0 }
  },
})

router.afterEach((route) => {
  document.title = `WebGPU Lab — ${route.meta.title}`
})
