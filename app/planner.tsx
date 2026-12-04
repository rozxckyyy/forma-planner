"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { mountPlanner } from "../src/planner/controller";
import type { SceneState } from "../src/planner/sceneState";

const PlannerScene = dynamic(() => import("./planner-scene"), {
  ssr: false,
  loading: () => <div className="scene-message" role="status">Загружается 3D-сцена…</div>,
});

export function Planner() {
  const root = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<SceneState | null>(null);

  useEffect(() => {
    if (root.current) return mountPlanner(root.current, setScene);
  }, []);

  return (
    <div ref={root} className="min-h-screen">
    <header className="topbar">
      <a className="brand" href="/" aria-label="Форма, главная"><span className="brand-icon" data-icon="brand"></span><span>форма<span className="brand-dot">.</span></span></a>
      <div className="top-divider"></div>
      <div className="project-heading"><strong id="project-name">Гостиная</strong><span id="save-status" role="status">Локальный проект</span></div>
      <div className="head-actions">
        <button id="account" className="button secondary" type="button" aria-label="Аккаунт" disabled><span data-icon="account"></span><span className="account-label">Войти</span></button>
        <button id="demo" className="button secondary"><span data-icon="layout"></span><span>Проекты</span><span data-icon="chevron"></span></button>
        <button id="export" className="button primary"><span data-icon="download"></span><span>Экспорт</span><span data-icon="chevron"></span></button>
      </div>
    </header>
    <main className="workspace">
      <aside className="left-panel" aria-label="Настройки проекта">
        <div className="panel-top"><span className="section-icon" data-icon="settings"></span><h2>Настройки проекта</h2><button id="sheet-toggle" className="icon-button mobile-only" aria-label="Свернуть настройки"><span data-icon="chevron"></span></button></div>
        <div id="settings-body">
          <section className="left-section">
            <h3>Комната</h3>
            <div className="template-wrap"><span data-icon="home"></span><select id="template" aria-label="Шаблон комнаты"><option value="living">Гостиная</option><option value="office">Офис</option><option value="kitchen">Кухня</option><option value="bedroom">Спальня</option><option value="custom">Своя комната</option></select><span data-icon="chevron"></span></div>
            <div className="dimensions"><label>Ширина, см<input type="number" id="width" min="100" max="2000" step="1" /></label><label>Длина, см<input type="number" id="depth" min="100" max="2000" step="1" /></label></div>
            <div className="room-meta"><span data-icon="ruler"></span><span id="area"></span><button id="room-edit" className="text-button">Контур стен</button></div>
          </section>
          <section className="left-section">
            <h3>Слои плана</h3>
            <div id="layers" className="layers"></div>
            <button id="background" className="button outline"> <span data-icon="image"></span> Подложка плана</button>
          </section>
          <section className="left-section purchase">
            <h3>Закупка</h3>
            <label id="mode-label" className="field-label">Режим<select id="mode"><option value="purchase">Под закупку</option><option value="simple">Свободная расстановка</option></select></label>
            <div id="purchase-fields">
              <label className="field-label">Способ закупки<select id="purchase-type"><option value="new">Новая покупка</option><option value="used">Б/У · объявления</option><option value="tender">Служебная закупка</option></select></label>
              <div className="dimensions"><label>Бюджет, ₽<input id="budget" type="number" min="0" max="100000000" /></label><label>На позицию, ₽<input id="item-budget" type="number" min="0" max="100000000" placeholder="Без лимита" /></label></div>
              <button id="tender" className="text-button" hidden>Реквизиты закупки</button>
            </div>
          </section>
        </div>
        <div className="panel-foot"><span data-icon="database"></span><span id="network-status">Проект хранится на устройстве</span></div>
      </aside>

      <section className="editor" aria-label="Редактор плана">
        <div className="editor-top"><div><h1>План комнаты</h1><p id="editor-subtitle"></p></div><div className="view-toggle" aria-label="Вид плана"><button className="active" id="view2" aria-pressed="true"><span data-icon="grid"></span>2D</button><button id="view3" aria-pressed="false"><span data-icon="cube"></span>3D</button></div></div>
        <div id="contour-controls" className="contour-controls" hidden>
          <p id="contour-hint"></p>
          <div className="contour-actions">
            <button type="button" className="button secondary" id="contour-remove">Убрать вершину</button>
            <button type="button" className="button secondary" id="contour-cancel">Отмена</button>
            <button type="button" className="button primary" id="contour-save">Сохранить контур</button>
          </div>
        </div>
        <div className="board">
          <div className="canvas-wrap" id="canvas-wrap"><canvas id="plan" tabIndex={0} aria-label="План комнаты. Выберите предмет щелчком. Стрелки перемещают выбранный предмет."></canvas>{scene && <PlannerScene state={scene} />}</div>
          <div className="board-tools" aria-label="Инструменты редактора">
            <button className="icon-button active" id="select-tool" title="Выбрать" aria-label="Выбрать"><span data-icon="cursor"></span></button>
            <button className="icon-button" id="add-tool" title="Добавить мебель" aria-label="Добавить мебель"><span data-icon="plus"></span></button>
            <button className="icon-button" id="point-tool" title="Инженерная точка" aria-label="Инженерная точка"><span data-icon="socket"></span></button>
            <button className="icon-button" id="walls-tool" title="Контур стен" aria-label="Контур стен"><span data-icon="polygon"></span></button>
            <button className="icon-button" id="edit-tool" title="Свойства выбранного элемента" aria-label="Свойства выбранного элемента"><span data-icon="edit"></span></button>
            <button className="icon-button history-tool" id="undo" title="Отменить последнее изменение" aria-label="Отменить последнее изменение" disabled><span data-icon="undo"></span></button>
            <button className="icon-button" id="redo" title="Повторить изменение" aria-label="Повторить изменение" disabled><span data-icon="redo"></span></button>
          </div>
          <div id="stage-hint" className="stage-hint" hidden></div>
          <div className="zoom-tools"><button className="icon-button" id="zoom-out" aria-label="Уменьшить масштаб"><span data-icon="minus"></span></button><button id="zoom-reset" title="Сбросить масштаб">100%</button><button className="icon-button" id="zoom-in" aria-label="Увеличить масштаб"><span data-icon="plus"></span></button></div>
        </div>
        <div className="editor-foot"><div className="legend"><span><i className="existing"></i>Своя мебель</span><span><i className="planned"></i>Из каталога</span><span><i className="passage"></i>Проход</span></div><button id="arrange" className="button primary"><span data-icon="sparkles"></span>Авторасстановка</button></div>
      </section>

      <aside className="right-panel" aria-label="Каталог и смета">
        <nav id="tabs" className="tabs" aria-label="Разделы проекта"><button data-tab="catalog" className="active">Каталог</button><button data-tab="estimate">Смета</button><button data-tab="audit">Проверки<span id="issue-count" className="issue-count"></span></button></nav>
        <div id="right-body" className="right-body"></div>
        <footer className="estimate-footer"><div><span>Итого по смете</span><strong id="total"></strong></div><span id="budget-status"></span></footer>
      </aside>
    </main>
    <dialog id="dialog"><form id="dialog-form" method="dialog"><header className="dialog-header"><h2 id="dialog-title"></h2><button className="icon-button" type="button" id="dialog-close" aria-label="Закрыть"><span data-icon="x"></span></button></header><div id="dialog-body"></div><footer id="dialog-actions"></footer></form></dialog>
    <input type="file" id="import-file" accept=".json,application/json" hidden />
    <input type="file" id="background-file" accept="image/*" hidden />
    <input type="file" id="background-camera" accept="image/*" capture="environment" hidden />
    <div id="toast" role="status" hidden></div>
    </div>
  );
}
