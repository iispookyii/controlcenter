/* Shared, non-secret staff roster. Loaded by the browser and API so Google
   sign-in and the visible Staff List use the same source of truth. */
const roster = [
  { id: "e10", name: "Charmaine M. Mallillin", email: "actinst.admin@gmail.com", designation: "Manager/CTO", type: "manager", contactNumber: "0975 648 3020", status: "Regular", joinDate: "2022-08-01" },
  { id: "e11", name: "Angelina A. Aquino", email: "actianj@gmail.com", designation: "Supervisor", type: "supervisor", contactNumber: "0977 244 7079", status: "Regular", joinDate: "2026-05-18" },
  { id: "e12", name: "Marissa R. Visitacion", email: "marissavisitacion822@gmail.com", designation: "Admin Staff", type: "staff", contactNumber: "9287701217", status: "Probationary", joinDate: "2026-08-03" },
  { id: "e13", name: "Edlene Lobendino", email: "actieds06@gmail.com", designation: "Admin Staff", type: "staff", contactNumber: "9693195520", status: "Regular", joinDate: "2026-03-19" },
  { id: "e14", name: "Sarah Claire V. Galutera", email: "galuterasarahclaire16@gmail.com", designation: "Admin Staff", type: "staff", contactNumber: "0916 2753 009", status: "Probationary", joinDate: "2026-07-03" },
  { id: "e15", name: "Abigail A. Gotanggo", email: "abigotanggo@gmail.com", designation: "Admin Staff", type: "staff", contactNumber: "9759032678", status: "Probationary", joinDate: "2026-07-02" },
  { id: "e16", name: "Christine Jane W. Ramos", email: "christenejaner@gmail.com", designation: "Admin Staff", type: "staff", contactNumber: "9552750248", status: "Probationary", joinDate: "2026-08-04" },
  { id: "e17", name: "Patricia Fae C. Ramel", email: "actitrish0303@gmail.com", designation: "Manager", type: "manager", contactNumber: "9128642554", status: "Regular", joinDate: "2025-03-03" },
  { id: "e18", name: "Princess Monica M. Manipon", email: "actimonica.ph@gmail.com", designation: "Admin Staff", type: "staff", contactNumber: "", status: "Probationary", joinDate: "2026-05-24" }
];
if (typeof module !== "undefined" && module.exports) module.exports = roster;
if (typeof window !== "undefined") window.ACTI_STAFF_ROSTER = roster;
