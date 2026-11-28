import { defineStore } from "pinia";

import { getAdminInfoApi, loginApi } from "@/api/admin";
import { resetRouter } from "@/router";
import { store } from "@/store";

import { AdminInfo, AdminLoginDto } from "@/api/admin/types";

import { useStorage } from "@vueuse/core";

export const useAdminStore = defineStore("admin", () => {
  const token = useStorage("accessToken", "");
  const forcePasswordChange = useStorage("forcePasswordChange", false);
  const id = ref(0);
  const username = ref("");
  const roles = ref<Array<string>>([]);

  function login(adminLoginDto: AdminLoginDto) {
    return new Promise<void>((resolve, reject) => {
      loginApi(adminLoginDto)
        .then((response) => {
          const {
            tokenType,
            accessToken,
            forcePasswordChange: mustChange,
          } = response.data;
          token.value = tokenType + " " + accessToken;
          forcePasswordChange.value = !!mustChange;
          resolve();
        })
        .catch((error) => {
          reject(error);
        });
    });
  }

  function getAdminInfo() {
    return new Promise<AdminInfo>((resolve, reject) => {
      getAdminInfoApi()
        .then(({ data }) => {
          if (!data) {
            return reject("Verification failed, please Login again.");
          }
          if (!data.roles || data.roles.length <= 0) {
            reject("getAdminInfoApi: roles must be a non-null array!");
          }
          id.value = data.id;
          username.value = data.username;
          roles.value = data.roles;
          forcePasswordChange.value = !!data.forcePasswordChange;
          resolve(data);
        })
        .catch((error) => {
          reject(error);
        });
    });
  }

  function logout() {
    return new Promise<void>((resolve) => {
      resetRouter();
      resetToken();
      resolve();
    });
  }

  function resetToken() {
    token.value = "";
    forcePasswordChange.value = false;
    id.value = 0;
    username.value = "";
    roles.value = [];
  }

  return {
    token,
    forcePasswordChange,
    id,
    username,
    roles,
    login,
    getAdminInfo,
    logout,
    resetToken,
  };
});

export function useAdminStoreHook() {
  return useAdminStore(store);
}
