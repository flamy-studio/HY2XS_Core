<!-- setup не задаёт имя компонента, а имя нужно для keepAlive -->
<script lang="ts">
export default {
  name: "Page401",
};
</script>

<script setup lang="ts">
import { reactive, toRefs } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const state = reactive({
  errGif: new URL(`../../assets/401_images/401.gif`, import.meta.url).href,
});

const { errGif } = toRefs(state);

const router = useRouter();

function back() {
  router.back();
}
</script>

<template>
  <div class="errPage-container">
    <el-button class="pan-back-btn" @click="back">{{
      $t("errorPage.back")
    }}</el-button>
    <el-row>
      <el-col :span="12">
        <h1 class="text-jumbo text-ginormous">{{ $t("errorPage.oops") }}</h1>
        <h2>{{ $t("errorPage.forbiddenTitle") }}</h2>
        <ul class="list-unstyled">
          <li>{{ $t("errorPage.forbiddenGo") }}</li>
          <li class="link-type">
            <router-link to="/">{{ $t("errorPage.backHome") }}</router-link>
          </li>
        </ul>
      </el-col>
      <el-col :span="12">
        <img
          :src="errGif"
          width="313"
          height="428"
          :alt="t('errorPage.forbiddenImageAlt')"
        />
      </el-col>
    </el-row>
  </div>
</template>

<style lang="scss" scoped>
.errPage-container {
  width: 800px;
  max-width: 100%;
  margin: 100px auto;

  .pan-back-btn {
    color: #fff;
    background: var(--el-color-primary);
    border: none !important;
  }

  .pan-gif {
    display: block;
    margin: 0 auto;
  }

  .pan-img {
    display: block;
    width: 100%;
    margin: 0 auto;
  }

  .text-jumbo {
    font-size: 60px;
    font-weight: 700;
    color: #484848;
  }

  .list-unstyled {
    font-size: 14px;

    li {
      padding-bottom: 5px;
    }

    a {
      color: var(--el-color-primary);
      text-decoration: none;

      &:hover {
        text-decoration: underline;
      }
    }
  }
}
</style>
