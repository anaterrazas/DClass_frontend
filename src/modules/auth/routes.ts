export default [
  {
    path: '/',           // URL base
    redirect: '/login'    // Redirección automática
  },
  {
    path: 'login',
    name:'Login',
    component: () => import('./pages/SignIn.vue')
  },
    {
    path: 'sign-up',
    component: () => import('./pages/SignUp.vue')
  },

]
