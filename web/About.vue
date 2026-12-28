<script setup lang="ts">
import { ref } from "vue";
const qq = ref<HTMLDialogElement>();
// Fallback for browsers without native dialog light dismissal.
let pressedOutside = false;
function onBackdrop(event: MouseEvent) {
  const dialog = event.currentTarget as HTMLDialogElement;
  if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
  const box = dialog.getBoundingClientRect();
  const outside =
    event.target === dialog &&
    (event.clientX < box.left ||
      event.clientX >= box.right ||
      event.clientY < box.top ||
      event.clientY >= box.bottom);
  if (event.type === "pointerdown") {
    pressedOutside = outside && event.button === 0;
  } else {
    if (pressedOutside && outside && event.detail > 0) dialog.close();
    pressedOutside = false;
  }
}
</script>
<template>
  <main class="about">
    <div class="intro">
      <div class="kicker">SNH48 GROUP　/　PHOTO ARCHIVE</div>
      <h1>关于成员影像库</h1>
      <p>
        每周汇集三个来源的照片，按成员整理，保留历次更新中的旧照片。同一成员的相同图片只展示一次。
      </p>
    </div>
    <section>
      <h2>照片来源</h2>
      <p>照片右下角的标签标明我们从哪里收录了这张照片。</p>
      <div class="sources">
        <article>
          <span>官网</span>
          <h3>
            <a
              href="https://www.snh48.com/member_list.html"
              target="_blank"
              rel="noopener noreferrer"
              >SNH48 GROUP 官网 ↗</a
            >
          </h3>
          <p>从总团及各分团官网收录公开的成员资料、头像和队服照。</p>
        </article>
        <article>
          <span>塞纳河档案</span>
          <h3>
            <a
              href="https://snh48wiki.top/"
              target="_blank"
              rel="noopener noreferrer"
              >塞纳河档案网站 ↗</a
            >&emsp;
            <a
              href="https://tools.abm48.com/member-archive"
              target="_blank"
              rel="noopener noreferrer"
              >APP 下载 ↗</a
            >
          </h3>
          <p>由路空空k维护，提供成员资料及档案中保留的照片链接。</p>
          <a
            href="https://space.bilibili.com/60064858/"
            target="_blank"
            rel="noopener noreferrer"
            >路空空k的 B 站主页 ↗</a
          ><br />
          <a href="mailto:lukk2026@163.com">lukk2026@163.com</a>
        </article>
        <article>
          <span>粉丝站</span>
          <h3>
            <a
              href="https://snh48-group-member-girls-gsz-1301155593.cos.ap-shanghai.myqcloud.com/SNH48_GROUP_MEMBER_GIRLS_GSZ/memberListSearch.html"
              target="_blank"
              rel="noopener noreferrer"
              >SNH48 GROUP 历年公式照检索 ↗</a
            >
          </h3>
          <p>特别感谢这座图库的作者，长期整理了 3 万多张公式照与队服照，历年各团的照片收录得非常齐全。本站大部分照片都来自这份珍贵的整理成果。</p>
        </article>
      </div>
    </section>
    <section>
      <h2>更多</h2>
      <div class="links">
        <a
          href="https://tools.abm48.com/"
          target="_blank"
          rel="noopener noreferrer"
          ><b>ABM48 工具箱 ↗</b>提供 ABM48 APP 和塞纳河档案 APP
          下载，汇集应援资源、数据查询、口袋48 录播下载与音视频剪辑工具。</a
        >
        <a
          href="https://cp.abm48.com/"
          target="_blank"
          rel="noopener noreferrer"
          ><b>塞纳河档案 · CP ↗</b>在 3D 关系图中探索成员之间的联系，查看 CP
          别名、时间线和同人文推荐。</a
        >
        <a href="https://abm48.com/" target="_blank" rel="noopener noreferrer"
          ><b>小偶像音乐网站 ↗</b>ABM48
          写给小偶像的音乐网站，收录在团、退团、毕业成员的歌曲。</a
        >
        <a
          href="https://tsh.abm48.com/"
          target="_blank"
          rel="noopener noreferrer"
          ><b>谭思慧应援站 ↗</b>查看谭思慧的个人简介和演唱记录，回看口袋48
          直播，浏览歌曲切片、精彩片段和粉丝安利。</a
        >
        <a
          href="https://github.com/30466/snh48-member-audit"
          target="_blank"
          rel="noopener noreferrer"
          ><b>影像库 GitHub 仓库 ↗</b
          >查看网站源码、照片采集流程与成员映射说明。</a
        >
        <a
          href="https://me.abm48.com/"
          target="_blank"
          rel="noopener noreferrer"
          ><b>我的个人主页 ↗</b>了解影像库维护者和其他个人项目。</a
        >
      </div>
    </section>
    <section>
      <h2>联系影像库维护者</h2>
      <p>如果发现照片归属有误或链接失效，请附上成员姓名和图片链接。</p>
      <div class="contacts">
        <span>邮箱</span><a href="mailto:me@abm48.com">me@abm48.com</a>
        <span>QQ</span
        ><button type="button" aria-haspopup="dialog" @click="qq?.showModal()">
          添加 QQ
        </button>
      </div>
      <dialog
        id="qq"
        ref="qq"
        aria-labelledby="qq-title"
        closedby="any"
        @pointerdown="onBackdrop"
        @click="onBackdrop"
      >
        <div class="spread">
          <strong id="qq-title">用 QQ 扫码添加好友</strong>
          <button aria-label="关闭二维码" @click="qq?.close()">×</button>
        </div>
        <img
          loading="lazy"
          :src="'/contact-qq.jpg'"
          alt="影像库维护者 QQ 二维码，QQ 号 3046602058"
        />
      </dialog>
    </section>
  </main>
</template>
