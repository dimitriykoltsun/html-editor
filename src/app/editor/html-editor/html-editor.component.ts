import {
  Component,
  AfterViewInit,
  OnDestroy,
  forwardRef,
  ChangeDetectorRef,
  ViewChild,
  ElementRef,
  QueryList,
  ViewChildren,
  ViewEncapsulation,
  inject,
  signal,
  afterRenderEffect,
  computed,
  effect,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import interact from 'interactjs';
import { MatDialog } from '@angular/material/dialog';
import { HtmlEditorDialogComponent } from '../html-editor-dialog/html-editor-dialog.component';
import {
  LinkDialogComponent,
  LinkDialogData,
  LinkDialogResult,
} from '../link-dialog/link-dialog.component';
import {
  CellRange,
  extendMergedColumns,
  extendMergedRows,
  hasMergedCells,
  mergeCells,
  mergedRange,
  splitCells,
} from '../table/cell-merge';
import { ClickOutsideDirective } from '../click-outside.directive';
import { PreviewComponent } from '../preview/preview.component';
import { PAGE_BREAK_CLASS, PageJoint, PageLayout, TEXT_CLASS, contentBottom, wrapLooseText } from '../pagination/page-layout';
import { PAGE_GAP_PX, PAGE_PADDING_PX, computePageMetrics } from '../pagination/page-metrics';
import {
  FOOTER_BLOCK_ID,
  HEADER_BLOCK_ID,
  PAGE_BOUNDARY_CLASS,
  cleanDocumentHtml,
  markHeaderCells,
  serializeDocument,
  splitDocument,
} from '../document/document-html';
import { downloadBlob, safeFilename } from '../export/download';
import { ExportKind, ExportPanelComponent, ExportRequest } from '../export-panel/export-panel.component';
import { PageListComponent } from '../page-list/page-list.component';
import { SketchGeometry, SketchShape, measureSketch, sketchPages } from '../pagination/page-sketch';
import {
  BlockProperty,
  breaksBefore,
  formatBlocks,
  leaveHeading,
  listItem,
  selectedBlocks,
  setBreakBefore,
} from '../document/block-format';
import {
  BorderSide,
  TableStyle,
  equalizeColumns,
  fillCells,
  hiddenBorders,
  setTableStyle,
  tableStyle,
  toggleBorder,
} from '../table/cell-format';
import {
  EditorField,
  HeaderFooterPart,
  HeaderFooterState,
  PanelContext,
  ParagraphState,
  SettingsPanelComponent,
  TableAction,
  TableState,
} from '../settings-panel/settings-panel.component';
import { ColorMenuComponent } from '../ui/color-menu.component';
import { toHex } from '../ui/color';
import { resetWindow } from '../ui/drag-window.directive';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, SelectOption } from '../ui/select.component';
import {
  DocumentObject,
  ObjectState,
  StyleName,
  findObject,
  holdsCaret,
  readObject,
  styleObject,
} from '../object-bar/document-object';
import { startColumnDrag } from '../table/column-resize';
import { ObjectBarComponent } from '../object-bar/object-bar.component';

/** Панели, нажатие в которых не снимает выделение. */
const SELECTION_UI =
  '.html-editor--chrome, .html-editor--panel, .html-editor--phone-bar, .html-editor--object-bar, ' +
  '.html-editor--tray, .cdk-overlay-container';

/** Ширина колонок каждой раскладки. */
const COLUMN_CLASSES: Record<string, string[]> = {
  '1:1': ['html-editor--col-6', 'html-editor--col-6'],
  '1:3': ['html-editor--col-3', 'html-editor--col-9'],
  '3:1': ['html-editor--col-9', 'html-editor--col-3'],
  '1:1:1': ['html-editor--col-4', 'html-editor--col-4', 'html-editor--col-4'],
  '1:2:1': ['html-editor--col-3', 'html-editor--col-6', 'html-editor--col-3'],
};

/** Колонтитул: мастер или его копия на другом листе. */
const HEADER_FOOTER_SELECTOR = `#${HEADER_BLOCK_ID}, #${FOOTER_BLOCK_ID}, [data-hf-clone]`;

const newId = () => (~~(Math.random() * 1e8)).toString(16);

/** Действия над таблицей, у которой стоит курсор. */
interface TableTools {
  readonly table: HTMLTableElement;
  range(): CellRange;
  select(cell: HTMLTableCellElement): void;
  addRow(below: boolean): void;
  addColumn(right: boolean): void;
  merge(): void;
  split(): void;
  remove(): void;
}

function caretRangeAt(x: number, y: number): Range | null {
  if (document.caretRangeFromPoint) {
    return document.caretRangeFromPoint(x, y);
  }
  // Firefox до версии 128 знает только этот способ.
  const position = (document as any).caretPositionFromPoint?.(x, y);
  if (!position) {
    return null;
  }
  const range = document.createRange();
  range.setStart(position.offsetNode, position.offset);
  return range;
}

/** Экранирует текст для вставки в HTML-строку и в атрибут в двойных кавычках. */
const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

@Component({
  selector: 'app-html-editor',
  templateUrl: './html-editor.component.html',
  styleUrls: ['./html-editor.component.scss', './editor-chrome.scss'],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => HtmlEditorComponent),
      multi: true,
    },
  ],
  encapsulation: ViewEncapsulation.None,
  host: {
    '(document:selectionchange)': 'scheduleToolbarSync()',
    '(document:keydown.escape)': 'closeMenus()',
    '(window:scroll)': 'onScroll()',
    '(window:resize)': 'placeObjectBar()',
  },
  imports: [
    CommonModule,
    ClickOutsideDirective,
    PreviewComponent,
    ColorMenuComponent,
    IconComponent,
    ObjectBarComponent,
    SelectComponent,
    SettingsPanelComponent,
    PageListComponent,
    ExportPanelComponent,
  ],
})
export class HtmlEditorComponent
  implements AfterViewInit, OnDestroy, ControlValueAccessor
{
  /** Документ в том виде, в каком его знает форма (без интерфейса редактора). */
  content: string = '';
  /** То же с подставленными значениями чипов — для превью и печати. */
  previewContent: string = '';
  previewState = signal(false);

  @ViewChild('editableContainer', { static: true })
  editableContainer!: ElementRef;
  @ViewChild('tableConstructorBody', { static: true })
  tableConstructorBody!: ElementRef;
  @ViewChildren('tableConstructorElement')
  tableConstructorElements!: QueryList<ElementRef>;
  @ViewChild('rows', { static: true }) tableConstructorRows!: ElementRef;
  @ViewChild('cols', { static: true }) tableConstructorCols!: ElementRef;
  initContentEventsBool = false;
  selectedTableId: any;
  htmlItem: any;
  selectedAssetsImg = '';
  selectedAssetsVideo = '';
  showVideoDialog = false;
  showDialog = false;
  imgURL = null;

  nodeWithCarret: any;

  /** Взведён между printDocument() и afterprint: печатать после rendered превью. */
  private pendingPrint = false;

  /** Файл собирается: документ построен за пределами экрана. */
  exporting = signal<ExportKind | null>(null);
  /** Сообщение о результате экспорта. */
  notice = signal('');
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly saveFile = downloadBlob;
  /** Экспорт загружается по первому нажатию, а не со страницей. */
  private readonly createPdf = async (pages: HTMLElement[]) =>
    (await import('../export/pdf/pdf-document')).createPdf(pages);
  private readonly createDocx = async (page: HTMLElement) =>
    (await import('../export/docx/docx-document')).createDocx(page, {
      format: this.selectedPaperFormat(),
      orientation: this.cropFormat(),
    });

  imgContainerId = 'imgContainerId-';
  videoContainerId = 'videoContainerId-';
  videoURL = '';

  html: any;
  paperFormatList = [
    {
      title: 'Format A4',
      name: 'A4',
      portrait: 21,
      landscape: 29.7,
    },
    {
      title: 'Format A3',
      name: 'A3',
      portrait: 29.7,
      landscape: 42,
    },
  ];
  selectedPaperFormat = signal(this.paperFormatList[0]);
  cropFormat = signal<'portrait' | 'landscape'>('portrait');
  private paperFormatChanged = effect(() => {
    this.selectedPaperFormat();
    this.cropFormat();
    this.compact();
    this.schedulePageBoundaries();
  });
  selectedItem: any;
  /** Следят за высотой таблиц, чтобы ручки столбцов были им по росту. */
  private tableObservers = new WeakMap<HTMLTableElement, ResizeObserver>();
  showTableConstructor = signal(false);

  // ===== Панель настроек =====

  panel = signal<PanelContext>('text');
  /** Развёрнута или свёрнута в кнопку внизу; на узком экране вначале свёрнута. */
  panelOpen = signal(true);
  /** Чем стала убранная панель: кнопкой внизу или ничем. */
  panelInTray = signal(true);
  /** Панель перетащили: она стоит поверх листа, а не справа от него. */
  panelFloating = signal(false);
  rulers = signal(true);
  showInsert = signal(false);
  paragraph = signal<ParagraphState | null>(null);
  tableState = signal<TableState | null>(null);
  headerFooter = signal<HeaderFooterState | null>(null);
  hasHeader = signal(false);
  hasFooter = signal(false);
  readonly paperNames = this.paperFormatList.map((format) => format.name);
  private readonly tables = new Map<string, TableTools>();
  private activeTable: TableTools | null = null;

  // ===== Выбранный элемент =====

  /** Таблица, колонки, картинка, линия или поле, у которых открыта полоса кнопок. */
  private object: DocumentObject | null = null;
  objectState = signal<ObjectState | null>(null);
  private readonly objectBarMoved = afterRenderEffect(() => {
    this.objectState();
    this.tableState();
    this.placeObjectBar();
  });

  // ===== Страницы и экран =====

  /** Телефон: текст во всю ширину, без листов. */
  compact = signal(false);
  /** Размер листа в сантиметрах с учётом ориентации. */
  sheetSize = computed(() => {
    const { portrait, landscape } = this.selectedPaperFormat();
    return this.cropFormat() === 'portrait'
      ? { width: portrait, height: landscape }
      : { width: landscape, height: portrait };
  });
  rulerX = computed(() => Array.from({ length: Math.ceil(this.sheetSize().width) }, (_, i) => i));
  rulerY = computed(() => Array.from({ length: Math.ceil(this.sheetSize().height) }, (_, i) => i));
  pageSketches = signal<SketchShape[][]>([]);
  currentPage = signal(0);
  previewZoom = signal(1);
  private pagePitch = 0;
  /** Блок, с которого начинается лист после стыка; null — стык внутри блока. */
  private pageStarts: (HTMLElement | null)[] = [];
  private sketchTimer: ReturnType<typeof setTimeout> | undefined;
  private phone: MediaQueryList | undefined;
  private readonly onPhoneChange = () => this.compact.set(!!this.phone?.matches);
  private narrow: MediaQueryList | undefined;
  private readonly onNarrowChange = () => {
    this.panelOpen.set(!this.narrow?.matches);
    this.dockPanel();
  };

  showExport = signal(false);
  private exportName = '';
  @ViewChild('exportButton', { static: true }) exportButton!: ElementRef<HTMLButtonElement>;

  tableCount = 0;

  readonly fieldsList: EditorField[] = [
    {
      name: 'Company',
      type: 'company',
      icon: 'apartment',
      key: 'f__company',
      id: 1,
    },
    {
      name: 'Date and time',
      type: 'DateTime',
      icon: 'calendar_clock',
      key: 'f__time',
      id: 2,
    },
    {
      name: 'Email',
      type: 'Email',
      icon: 'mail',
      key: 'f__email',
      id: 3,
    },
    {
      name: 'User',
      type: 'User',
      icon: 'perm_identity',
      key: 'f__user',
      id: 4,
    },
    {
      name: 'Text',
      type: 'Text',
      icon: 'title',
      key: 'f__text',
      id: 5,
    },
    {
      name: 'Number',
      type: 'Number',
      icon: 'numbers',
      key: 'f__number',
      id: 6,
    },
    {
      name: 'Location',
      type: 'GeoLocation',
      icon: 'location_searching',
      key: 'f__location',
      id: 7,
    },
    {
      name: 'Reference',
      type: 'Reference',
      icon: 'compare_arrows',
      key: 'f__reference',
      id: 8,
    },
    {
      name: 'Page number',
      type: 'PageNumber',
      icon: 'tag',
      key: 'f__page',
      id: 9,
    },
  ];
  paragraphFormatList = [
    {
      lable: 'Normal',
      tag: 'p',
    },
    {
      lable: 'Heading 1',
      tag: 'h1',
    },
    {
      lable: 'Heading 2',
      tag: 'h2',
    },
    {
      lable: 'Heading 3',
      tag: 'h3',
    },
    {
      lable: 'Heading 4',
      tag: 'h4',
    },
    {
      lable: 'Heading 5',
      tag: 'h5',
    },
    {
      lable: 'Heading 6',
      tag: 'h6',
    },
  ];
  /** Стиль абзаца в списке показывает сам себя. */
  readonly formatOptions: SelectOption[] = this.paragraphFormatList.map(({ tag, lable }, level) => ({
    value: tag,
    label: lable,
    font: level ? `700 ${[26, 22, 18, 16, 14, 12][level - 1]}px/1.3 var(--he-ui-font)` : undefined,
  }));
  selectedParagraphFormat = signal<any>(null);

  currentFontWeight = signal(false);
  currentItalic = signal(false);
  currentUnderLine = signal(false);
  currentStrikeThrough = signal(false);
  currentJustifyLeft = signal(false);
  currentJustifyCenter = signal(false);
  currentJustifyRight = signal(false);
  currentOrderedList = signal(false);
  currentUnorderedList = signal(false);
  currentColour = signal('');
  currentBackColour = signal('');

  selectedFontFamily = signal<any>(null);
  private pageBoundaryTimer: ReturnType<typeof setTimeout> | null = null;
  private headerFooterDirty = false;
  private mastersObserver: MutationObserver | null = null;
  private modelObserver: MutationObserver | null = null;
  private commitTimer: ReturnType<typeof setTimeout> | undefined;
  private viewReady = false;
  private hfResizeActive = false;
  private readonly pageLayout = new PageLayout(
    '#edit-wrap > .html-editor--inside-container'
  );
  private lastLayoutMs = 0;
  private toolbarTimer: ReturnType<typeof setTimeout> | undefined;

  fontFamilyList = [
    {
      lable: 'Manrope',
      value: 'Manrope, sans-serif',
    },
    {
      lable: 'Roboto',
      value: 'Roboto, sans-serif',
    },
  ];
  readonly fontOptions: SelectOption[] = this.fontFamilyList.map(({ lable, value }) => ({
    value,
    label: lable,
    font: `500 14px/20px ${value}`,
  }));

  selectedFontSize = signal<any>({ lable: '16px', value: '4' });
  fontSizeList = [
    {
      lable: '10px',
      value: '1',
    },
    {
      lable: '12px',
      value: '2',
    },
    {
      lable: '14px',
      value: '3',
    },
    {
      lable: '16px',
      value: '4',
    },
    {
      lable: '18px',
      value: '5',
    },
    {
      lable: '24px',
      value: '6',
    },
    {
      lable: '32px',
      value: '7',
    },
    {
      lable: '48px',
      value: '8',
    },
  ];

  readonly sizeOptions: SelectOption[] = this.fontSizeList.map(({ lable, value }) => ({ value, label: lable }));

  constructorData: any;

  startSelectedRowIndex = 0;
  old_startSelectedRowIndex: any;
  startSelectedCellIndex = 0;
  old_startSelectedCellIndex: any;
  endSelectedRowIndex: any;
  endSelectedCellIndex: any;

  maxRowIndex: any;
  maxCellIndex: any;
  minRowIndex: any;
  minCellIndex: any;
  blockAddCol = false;
  blockAddRow = false;
  selectedCells = [];

  onClickCellButton = false;

  td = `
        <td>
          <div class="table-cell" >
            <div contenteditable="true" ></div>
          </div>
        </td>`;

  colWidth: any;
  selectedTable: any;
  shearCol: any = {};
  dropSelectedItem: any = {};
  clickOutsideList: any[] = [];
  findedItemForApiName: any;
  selectedPreviewType: any;
  style: any = { height: '100%' };

  private chRef = inject(ChangeDetectorRef);
  private dialog = inject(MatDialog);
  private readonly root: HTMLElement = inject(ElementRef).nativeElement;

  private formatDate(d: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  }

  private formatTime(d: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /** Состояние кнопок — после того как выделение и команда уже применились. */
  scheduleToolbarSync() {
    clearTimeout(this.toolbarTimer);
    this.toolbarTimer = setTimeout(() => {
      const node = this.getSelectionStart() as Element | null;
      if (node && this.editableContainer.nativeElement.contains(node)) {
        this.checkSelection(node);
        this.followCaret(node);
      }
    }, 30);
  }

  /** Escape: меню тулбара и полосы выбранных элементов. */
  closeMenus() {
    for (const menu of [
      this.showTableConstructor,
      this.showInsert,
    ]) {
      menu.set(false);
    }
    if (this.narrow?.matches) {
      this.panelOpen.set(false);
    }
    this.closeExport();
    this.clickOutsideList.forEach((item) => item.toDo());
    this.selectObject(null);
  }

  ngAfterViewInit() {
    let self = this;
    this.phone = window.matchMedia?.('(max-width: 767px)');
    this.phone?.addEventListener('change', this.onPhoneChange);
    this.onPhoneChange();
    this.narrow = window.matchMedia?.('(max-width: 1199px)');
    this.narrow?.addEventListener('change', this.onNarrowChange);
    this.panelOpen.set(!this.narrow?.matches);
    this.editableContainer.nativeElement.innerHTML = `
      <div type="break" contenteditable="false"></div>
      <div class="html-editor--inside-container" style="height:${this.style.height}" contenteditable="true"></div>
    `;

    this.editableContainer.nativeElement.addEventListener('input', () =>
      this.commitChange()
    );

    this.editableContainer.nativeElement.addEventListener('mousedown', (event: MouseEvent) => {
      this.caretAboveBreak(event);
      this.caretIntoCell(event);
    });

    this.editableContainer.nativeElement.addEventListener('click', (event: MouseEvent) => {
      if (
        event.target === this.editableContainer.nativeElement ||
        event.target === this.insideContainer()
      ) {
        this.continueDocument(event.clientY);
      }
    });

    this.editableContainer.nativeElement.addEventListener(
      'keydown',
      function (this: any, event: KeyboardEvent) {
        self.checkLiTag(this);
        // Человек вернулся к тексту: полоса картинки или поля больше не нужна.
        if (self.object && !holdsCaret(self.object.kind) && !/^(Shift|Control|Alt|Meta)$/.test(event.key)) {
          self.selectObject(null);
        }
      }
    );
    this.editableContainer.nativeElement.addEventListener('click', (event: Event) =>
      this.selectObject(findObject(event.target as Element))
    );

    this.editableContainer.nativeElement.addEventListener(
      'keyup',
      function (event: any) {
        if ((event.keyCode == 8 || event.keyCode == 46) && self.selectedTable) {
          self.editableContainer.nativeElement
            .querySelector('#table-container-' + self.selectedTable)
            .remove();
          self.selectedTable = null;
        }
      }
    );

    if (this.html) {
      this.editableContainer.nativeElement.innerHTML = this.html;
    }

    this.tableConstructorBody.nativeElement.addEventListener(
      'mouseover',
      function (event: any) {
        let tArr = event.srcElement.id.split('-');

        self.tableConstructorRows.nativeElement.innerText = tArr[1];
        self.tableConstructorCols.nativeElement.innerText = tArr[2];

        if (!tArr[2]) {
          self.tableConstructorCols.nativeElement.innerText = '0';
        }
        if (!tArr[1]) {
          self.tableConstructorRows.nativeElement.innerText = '0';
        }
        for (var i = 1; i <= 10; i++) {
          for (var j = 1; j <= 10; j++) {
            let findedElement = self.tableConstructorElements.find(
              (element) => {
                if (
                  element.nativeElement.id ===
                  'tableConstructorElement-' + i + '-' + j
                ) {
                  return true;
                }
                return false;
              }
            );

            if (i <= +tArr[1] && j <= +tArr[2]) {
              findedElement!.nativeElement.classList.add('active');
            } else {
              findedElement!.nativeElement.classList.remove('active');
            }
          }
        }
      },
      false
    );
    this.constructorData = [];
    for (var i = 1; i <= 10; i++) {
      this.constructorData.push([]);
      for (var j = 1; j <= 10; j++) {
        this.constructorData[i - 1].push([]);
      }
    }

    let nodes = self.editableContainer.nativeElement.childNodes;
    let lstNode = this.findLastElement(nodes);
    self.moveCarret(lstNode, true);
    let wrapperOuter = document.getElementsByClassName(
      'html-editor--edit-wrap-outer'
    )[0];
    const resizeObs = new ResizeObserver(() => self.schedulePageBoundaries());
    resizeObs.observe(wrapperOuter);
    // Высоту полотна держит min-height, поэтому догрузившиеся картинки и шрифты
    // ResizeObserver не заметит. Событие load не всплывает — ловим на погружении.
    this.editableContainer.nativeElement.addEventListener(
      'load',
      () => this.schedulePageBoundaries(),
      true
    );
    document.fonts?.ready.then(() => this.viewReady && this.schedulePageBoundaries());

    // Синхронизация клонов: правки в мастер-блоках header/footer могут не менять
    // высоту (тогда ResizeObserver молчит) — ловим их MutationObserver'ом.
    const isOwnBoundaryNode = (node: Node): boolean =>
      node instanceof Element && node.classList.contains(PAGE_BOUNDARY_CLASS);
    const containsMaster = (node: Node): boolean =>
      node instanceof Element &&
      (node.id === 'html-editor--header-block' ||
        node.id === 'html-editor--footer-block' ||
        !!node.querySelector(
          '#html-editor--header-block, #html-editor--footer-block'
        ));
    this.mastersObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const target =
          mutation.target instanceof Element
            ? mutation.target
            : mutation.target.parentElement;
        if (!target || target.closest(`.${PAGE_BOUNDARY_CLASS}`)) {
          continue; // мутации внутри наших собственных клонов
        }
        if (
          target.closest('#html-editor--header-block, #html-editor--footer-block')
        ) {
          self.headerFooterDirty = true;
          self.schedulePageBoundaries();
          return;
        }
        // Добавление/удаление целого мастер-блока: mutation.target — контейнер
        // (#edit-wrap), closest() выше его не поймает — сканируем сами узлы.
        const changedNodes = [
          ...Array.from(mutation.addedNodes),
          ...Array.from(mutation.removedNodes),
        ];
        for (const node of changedNodes) {
          if (isOwnBoundaryNode(node)) {
            continue; // наши собственные клоны/разделители
          }
          if (containsMaster(node)) {
            self.headerFooterDirty = true;
            self.schedulePageBoundaries();
            return;
          }
        }
      }
    });
    this.mastersObserver.observe(this.editableContainer.nativeElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    this.setupHeaderFooterCloneEditing();
    this.setupTextFlow();
    this.clickOutsideElement();
    this.editableContainer.nativeElement.addEventListener('click', (event: Event) => {
      const button = (event.target as Element).closest<HTMLElement>('.html-editor--page-gap button');
      if (button) {
        this.removeBreakAt(button);
      }
    });

    this.viewReady = true;
    if (!this.html) {
      this.renderDocument();
    }
    // Кнопки, меню, drag и ресайз меняют DOM без события input — ловим любую
    // мутацию. Служебные изменения отсеивает сравнение в commitChange().
    this.modelObserver = new MutationObserver((mutations) => {
      clearTimeout(this.commitTimer);
      this.commitTimer = setTimeout(() => this.commitChange(), 100);
      const text = this.insideContainer();
      if (mutations.some((mutation) => text?.contains(mutation.target))) {
        this.repaginate();
      }
    });
    this.modelObserver.observe(this.editableContainer.nativeElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    this.chRef.detectChanges();
  }

  ngOnDestroy() {
    this.mastersObserver?.disconnect();
    this.modelObserver?.disconnect();
    clearTimeout(this.commitTimer);
    this.phone?.removeEventListener('change', this.onPhoneChange);
    this.narrow?.removeEventListener('change', this.onNarrowChange);
    clearTimeout(this.sketchTimer);
    clearTimeout(this.toolbarTimer);
    clearTimeout(this.noticeTimer);
    clearTimeout(this.pageBoundaryTimer ?? undefined);
    this.pageLayout.destroy();
    this.viewReady = false;
    // Слушатель кликов на document живёт дольше компонента.
    this.clickOutsideList = [];
  }

  /** Передаёт документ форме, если он действительно изменился. */
  private commitChange() {
    clearTimeout(this.commitTimer);
    markHeaderCells(this.editableContainer.nativeElement);
    const html = serializeDocument(this.editableContainer.nativeElement);
    if (html === this.content) {
      return;
    }
    this.content = html;
    this.propagateChange(html);
  }

  /** Показывает документ из this.content и подключает его к редактору. */
  private renderDocument() {
    const host: HTMLElement = this.editableContainer.nativeElement;
    const inside = host.querySelector('.html-editor--inside-container');
    if (!inside) {
      return;
    }
    const { header, body, footer } = splitDocument(this.content);
    host
      .querySelectorAll(`#${HEADER_BLOCK_ID}, #${FOOTER_BLOCK_ID}`)
      .forEach((el) => el.remove());
    inside.innerHTML = body;
    wrapLooseText(inside as HTMLElement);
    host.insertAdjacentHTML('afterbegin', header);
    host.insertAdjacentHTML('beforeend', footer);

    this.selectedTable = null;
    this.selectedTableId = null;
    this.selectObject(null);
    this.tables.clear();
    this.activeTable = null;
    this.paragraph.set(null);
    this.panel.set('text');
    this.hydrateDocument();

    // Точка отсчёта для commitChange(): открытие документа — не правка.
    this.content = serializeDocument(host);
    this.headerFooterDirty = true;
    this.schedulePageBoundaries();
  }

  /**
   * Возвращает интерфейс и обработчики элементам, пришедшим готовым HTML:
   * при вставке их подключают generateTable, generatecol6 и остальные методы.
   */
  private hydrateDocument() {
    const host: HTMLElement = this.editableContainer.nativeElement;
    this.clickOutsideList = this.clickOutsideList.filter(
      (item) => item.element?.isConnected
    );
    host
      .querySelectorAll<HTMLElement>('.html-editor--row[id]')
      .forEach((row) => this.wireColumns(row.id, row.getAttribute('type')));
    host
      .querySelectorAll<HTMLTableElement>('table[id^="table_resize_"]')
      .forEach((table) => this.hydrateTable(table));
    host
      .querySelectorAll<HTMLElement>('.img-wrap[id]')
      .forEach((media) => this.wireMedia(media.id));
    host.querySelectorAll('hr').forEach((line) => this.prepareLine(line));
    for (const type of ['header', 'footer'] as const) {
      if (document.getElementById(`html-editor--${type}-block`)) {
        this.wireHeaderFooter(type);
      }
    }
    this.syncHeaderFooterFlags();
  }

  private hydrateTable(table: HTMLTableElement) {
    const id = table.id.replace('table_resize_', '');
    const container = table.closest('.table-container');
    const firstRow = table.rows[0];
    if (container?.id !== `table-container-${id}` || !firstRow?.cells.length) {
      return;
    }
    for (const cell of Array.from(firstRow.cells)) {
      cell.insertAdjacentHTML(
        'afterbegin',
        this.tableColumnControls(firstRow.cells.length)
      );
    }
    for (const row of Array.from(table.rows)) {
      row.cells[0]?.insertAdjacentHTML('afterbegin', this.tableRowControls());
    }
    table.insertAdjacentHTML(
      'beforebegin',
      `<div class="html-editor--table-edit"><button class="select-all" id="select-all-${id}"></button></div>`
    );
    container.classList.add('html-editor--hide-actions');
    this.generateTable(null, table);
  }

  findLastElement(nodes: any, index = 1): any {
    if (nodes[nodes.length - index]) {
      if (nodes[nodes.length - index]?.nodeName !== '#text') {
        return nodes[nodes.length - index];
      } else {
        return this.findLastElement(nodes, ++index);
      }
    }
  }

  schedulePageBoundaries() {
    if (this.pageBoundaryTimer) {
      clearTimeout(this.pageBoundaryTimer);
    }
    this.pageBoundaryTimer = setTimeout(() => this.renderPageBoundaries(), 150);
  }

  /**
   * Пересчёт сразу после правки, до отрисовки кадра: сдвиги адресуют блоки по
   * номеру, и новый абзац иначе на мгновение сбил бы раскладку. Если документ
   * раскладывается долго, пересчёт откладывается, чтобы не тормозить ввод.
   */
  private repaginate() {
    if (this.lastLayoutMs > 40) {
      this.schedulePageBoundaries();
    } else {
      this.renderPageBoundaries();
    }
  }

  renderPageBoundaries() {
    clearTimeout(this.pageBoundaryTimer ?? undefined);
    const host: HTMLElement | undefined = this.editableContainer?.nativeElement;
    const inside = this.insideContainer();
    if (!host || !inside) {
      return;
    }
    // Редактор скрыт превью (display:none) — все замеры нулевые. После закрытия
    // превью ResizeObserver сработает на возврате размеров и пересчитает заново.
    if (this.previewState()) {
      return;
    }
    if (this.compact()) {
      this.showWithoutPages(host);
      return;
    }
    const started = performance.now();
    // Разделитель, вставленный в текст из буфера обмена.
    inside
      .querySelectorAll(`.${PAGE_BOUNDARY_CLASS}`)
      .forEach((el) => el.remove());

    const header = document.getElementById(HEADER_BLOCK_ID);
    const footer = document.getElementById(FOOTER_BLOCK_ID);
    const metrics = computePageMetrics(
      this.selectedPaperFormat(),
      this.cropFormat(),
      header?.offsetHeight ?? 0,
      footer?.offsetHeight ?? 0
    );
    const pitch = metrics.pageHeightPx + PAGE_GAP_PX;
    const { pages, joints, starts } = this.pageLayout.update(inside, {
      contentHeight: metrics.contentHeightPx,
      pitch,
    });

    this.pagePitch = pitch;
    this.pageStarts = joints.map(
      (_, i) =>
        (Array.from(starts.entries()).find(
          ([el, page]) => page === i + 1 && el.parentElement === this.textAround(el)
        )?.[0] as HTMLElement | undefined) ?? null
    );

    // Полотно всегда занимает целое число листов, мастер-footer прижат к низу.
    host.style.minHeight = `${pages * pitch - PAGE_GAP_PX}px`;

    const layer = this.boundaryLayer(host);
    const textTop = inside.getBoundingClientRect().top - host.getBoundingClientRect().top;
    while (layer.children.length > joints.length) {
      layer.lastElementChild!.remove();
    }
    joints.forEach((joint, i) => {
      let boundary = layer.children[i] as HTMLElement | undefined;
      if (!boundary) {
        boundary = this.buildPageBoundary();
        layer.appendChild(boundary);
      } else if (this.headerFooterDirty) {
        boundary.replaceChildren(...Array.from(this.buildPageBoundary().childNodes));
      }
      const top = textTop + i * pitch + metrics.contentHeightPx;
      const sheetEnd = (i + 1) * pitch - PAGE_GAP_PX;
      boundary.style.top = `${top}px`;
      boundary.style.height = `${textTop + (i + 1) * pitch - top}px`;
      boundary.style.setProperty('--sheet-end', `${sheetEnd - top}px`);
      this.renderTableJoint(boundary, joint, top + host.getBoundingClientRect().top);
      this.labelJoint(boundary, i, !!(joint.table ?? joint.row));
    });
    this.headerFooterDirty = false;
    this.fillPageNumbers();
    // Наши собственные мутации не должны выглядеть правкой мастеров.
    this.mastersObserver?.takeRecords();
    this.lastLayoutMs = performance.now() - started;
    this.placeObjectBar();
    this.scheduleSketch(inside, { pages, pitch, contentHeight: metrics.contentHeightPx });
  }

  private insideContainer(): HTMLElement | null {
    return (
      this.editableContainer?.nativeElement?.querySelector(
        '.html-editor--inside-container'
      ) ?? null
    );
  }

  /** Текст, в котором стоит блок: сам документ или вложенный блок после таблицы. */
  private textAround(block: Element): HTMLElement {
    const text = block.parentElement?.closest<HTMLElement>(`.${TEXT_CLASS}`);
    return text && !text.closest('table, .html-editor--row') ? text : this.insideContainer()!;
  }

  /** Слой разделителей поверх листа: в редактируемый текст они не входят. */
  private boundaryLayer(host: HTMLElement): HTMLElement {
    let layer = host.querySelector<HTMLElement>(':scope > .html-editor--page-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'html-editor--page-layer';
      layer.setAttribute('contenteditable', 'false');
      host.prepend(layer);
    }
    return layer;
  }

  private buildPageBoundary(): HTMLElement {
    const boundary = document.createElement('div');
    boundary.className = PAGE_BOUNDARY_CLASS;
    boundary.setAttribute('contenteditable', 'false');
    const footer = document.getElementById(FOOTER_BLOCK_ID);
    if (footer) {
      boundary.appendChild(this.buildHeaderFooterClone(footer));
    }
    const gap = document.createElement('div');
    gap.className = 'html-editor--page-gap';
    gap.innerHTML = '<span></span><button type="button" hidden>Remove break</button>';
    boundary.appendChild(gap);
    const header = document.getElementById(HEADER_BLOCK_ID);
    if (header) {
      boundary.appendChild(this.buildHeaderFooterClone(header));
    }
    return boundary;
  }

  /**
   * Таблица на стыке: закрывает пустую часть перенесённой строки, рисует
   * верхнюю линию на новом листе и повторяет шапку.
   */
  private renderTableJoint(boundary: HTMLElement, joint: PageJoint, top: number) {
    const nodes: HTMLElement[] = [];
    const table = joint.table ?? joint.row?.closest('table') ?? undefined;
    if (table && joint.row) {
      const frame = table.getBoundingClientRect();
      const left = frame.left - boundary.getBoundingClientRect().left;
      const rowTop = joint.row.getBoundingClientRect().top + 1;
      const cover = document.createElement('div');
      cover.className = 'html-editor--page-cover';
      cover.style.top = `${rowTop - top}px`;
      cover.style.height = `${Math.max(0, top - rowTop)}px`;
      const next = document.createElement('div');
      next.className = 'html-editor--page-table-start';
      next.classList.toggle('to_remove', !!table.closest('.table-container.to_remove'));
      next.style.left = `${left}px`;
      next.style.width = `${frame.width}px`;
      nodes.push(cover, next);
      if (joint.table) {
        next.appendChild(this.buildTableHeaderCopy(joint.table));
      }
    }
    boundary
      .querySelectorAll(':scope > .html-editor--page-cover, :scope > .html-editor--page-table-start')
      .forEach((el) => el.remove());
    boundary.append(...nodes);
  }

  private buildTableHeaderCopy(table: HTMLTableElement): HTMLElement {
    const copy = table.cloneNode(false) as HTMLTableElement;
    const row = table.rows[0].cloneNode(true) as HTMLTableRowElement;
    copy.removeAttribute('id');
    copy.style.tableLayout = 'fixed';
    row
      .querySelectorAll(
        '.html-editor--table-edit-rows, .html-editor--table-edit-columns, .html-editor--cell-info-wrap, .resize-element'
      )
      .forEach((el) => el.remove());
    [row, ...Array.from(row.querySelectorAll('*'))].forEach((el) => {
      el.removeAttribute('id');
      el.removeAttribute('contenteditable');
      el.classList.remove('active', 'to_remove');
    });
    Array.from(table.rows[0].cells).forEach((cell, i) => {
      row.cells[i].style.boxSizing = 'border-box';
      row.cells[i].style.width = `${cell.getBoundingClientRect().width}px`;
    });
    copy.createTBody().appendChild(row);
    return copy;
  }

  /** Ввод и буфер обмена в документе, разложенном по листам. */
  private setupTextFlow() {
    const host: HTMLElement = this.editableContainer.nativeElement;
    host.addEventListener('input', (event) => {
      this.wrapTypedText();
      // Пересчёт идёт в микрозадаче после ввода; курсор мог уйти на новый лист.
      if (!(event.target as Element).closest?.('[data-hf-clone]')) {
        requestAnimationFrame(() => this.revealCaret());
      }
    });
    host.addEventListener('paste', (event) =>
      leaveHeading(event.clipboardData?.getData('text/html') ?? '')
    );
    for (const type of ['copy', 'cut', 'dragstart']) {
      host.addEventListener(
        type,
        () => {
          this.pageLayout.suspend();
          setTimeout(() => this.pageLayout.resume());
        },
        true
      );
    }
  }

  /** Первый текст в пустом документе браузер кладёт без абзаца. */
  private wrapTypedText() {
    const node = window.getSelection()?.anchorNode;
    if (node instanceof Text && node.parentNode === this.insideContainer()) {
      document.execCommand('formatBlock', false, 'p');
    }
  }

  /** Прокручивает страницу к курсору, только если он вышел за экран. */
  private revealCaret() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !this.editableContainer.nativeElement.contains(selection.focusNode)) {
      return;
    }
    const range = document.createRange();
    range.setStart(selection.focusNode!, selection.focusOffset);
    const node = selection.focusNode!;
    const element = node instanceof Element ? (node.children[selection.focusOffset] ?? node) : null;
    const rect = range.getClientRects?.()[0] ?? element?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    const toolbar = document.querySelector('.html-editor--chrome')?.getBoundingClientRect();
    const top = Math.max(0, toolbar?.bottom ?? 0) + 8;
    const bottom = window.innerHeight - (this.compact() ? 88 : 24);
    if (rect.bottom > bottom) {
      window.scrollBy(0, rect.bottom - bottom);
    } else if (rect.top < top) {
      window.scrollBy(0, rect.top - top);
    }
  }

  /**
   * Клик по пустому месту под текстом: продолжить документ. После таблицы,
   * колонок и картинок писать негде — добавляется абзац.
   */
  private continueDocument(y: number) {
    const inside = this.insideContainer();
    if (!inside || y < contentBottom(inside)) {
      return;
    }
    // Невидимый разрыв, после которого ничего нет: иначе новый абзац ушёл бы на другой лист.
    while (inside.lastElementChild?.classList.contains(PAGE_BREAK_CLASS)) {
      inside.lastElementChild.remove();
    }
    let last = inside.lastElementChild;
    if (!last || !/^(P|H[1-6]|UL|OL|BLOCKQUOTE|PRE)$/.test(last.tagName)) {
      last = document.createElement('p');
      last.appendChild(document.createElement('br'));
      inside.appendChild(last);
    }
    inside.focus({ preventScroll: true });
    this.moveCarret(last);
  }

  // Клоны редактируемы: contenteditable-структура мастера сохраняется,
  // правки зеркалятся через syncHeaderFooterInstances().
  private buildHeaderFooterClone(master: HTMLElement): HTMLElement {
    const clone = master.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    clone.classList.add('html-editor--page-boundary-clone');
    clone.setAttribute('data-hf-clone', master.getAttribute('type') ?? '');
    clone.style.removeProperty('width'); // инлайновая ширина мастера не тиражируется
    clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    this.unselect(clone);
    // Маркеры-грипы (marker-b/marker-t) остаются: ресайз работает на любой копии.
    return clone;
  }

  // Правка в любой копии колонтитула зеркалится в мастер и остальные копии.
  // Синхронизируются только регионы .html-editor--content с отличающимся
  // содержимым — узлы нетронутых регионов (чипы с id и слушателями) не
  // пересоздаются.
  private syncHeaderFooterInstances(source: HTMLElement) {
    const type = source.getAttribute('data-hf-clone');
    if (type !== 'header' && type !== 'footer') {
      return;
    }
    const master = document.getElementById(`html-editor--${type}-block`);
    const targets = [
      master,
      ...(Array.from(
        document.querySelectorAll(`[data-hf-clone="${type}"]`)
      ) as HTMLElement[]),
    ].filter((el): el is HTMLElement => !!el && el !== source);

    const sourceRegions = source.querySelectorAll('.html-editor--content');
    for (const target of targets) {
      const targetRegions = target.querySelectorAll('.html-editor--content');
      sourceRegions.forEach((region, i) => {
        const targetRegion = targetRegions[i];
        if (targetRegion && targetRegion.innerHTML !== region.innerHTML) {
          targetRegion.innerHTML = region.innerHTML;
          this.unselect(targetRegion);
        }
      });
    }
    this.fillPageNumbers();
    // Программная синхронизация не должна выглядеть правкой мастера.
    this.mastersObserver?.takeRecords();
  }

  // Реальные номера страниц во всех экземплярах колонтитулов: мастер-header —
  // страница 1, мастер-footer — последняя; клоны на стыке k — страницы k и k+1.
  private fillPageNumbers() {
    const host: HTMLElement = this.editableContainer.nativeElement;
    const boundaries = Array.from(
      host.querySelectorAll(`.html-editor--page-layer > .${PAGE_BOUNDARY_CLASS}`)
    );
    const total = boundaries.length + 1;
    const write = (el: Element, text: string) => {
      if (el.textContent !== text) {
        el.textContent = text;
      }
    };
    const setNumbers = (root: Element | null, page: number) => {
      if (!root) {
        return;
      }
      root
        .querySelectorAll('.pageNumber')
        .forEach((el) => write(el, String(page)));
      root
        .querySelectorAll('.totalPages')
        .forEach((el) => write(el, String(total)));
      root
        .querySelectorAll('[data-page-number]')
        .forEach((el) => write(el, `${page} / ${total}`));
    };
    setNumbers(document.getElementById('html-editor--header-block'), 1);
    setNumbers(document.getElementById('html-editor--footer-block'), total);
    boundaries.forEach((boundary, i) => {
      setNumbers(boundary.querySelector('[data-hf-clone="footer"]'), i + 1);
      setNumbers(boundary.querySelector('[data-hf-clone="header"]'), i + 2);
    });
  }

  // Интерактивность копий колонтитулов: синхронное редактирование,
  // выбор колонтитула нажатием, ресайз высоты на любой копии.
  private setupHeaderFooterCloneEditing() {
    const self = this;
    const host: HTMLElement = this.editableContainer.nativeElement;

    host.addEventListener('input', (event: Event) => {
      const instance = (event.target as Element | null)?.closest?.(
        '[data-hf-clone]'
      );
      if (instance) {
        self.syncHeaderFooterInstances(instance as HTMLElement);
      }
    });

    // Настройки в панели меняют мастер, копии пересоберёт пересчёт страниц.
    host.addEventListener('click', (event: Event) => {
      const instance = (event.target as Element | null)?.closest?.(
        '[data-hf-clone]'
      ) as HTMLElement | null;
      if (!instance) {
        return;
      }
      const type = instance.getAttribute('data-hf-clone');
      if (type !== 'header' && type !== 'footer') {
        return;
      }
      self.selectHeaderFooter(type);
    });

    // Ресайз высоты на любой копии: interactjs с селектором (делегирование
    // покрывает пересоздаваемые клоны). Высота применяется и к мастеру,
    // остальные копии подхватывают её при пересборке после конца drag'а.
    const wireCloneResize = (type: 'header' | 'footer') => {
      interact(`[data-hf-clone="${type}"]`).resizable({
        edges: {
          top: type === 'footer',
          bottom: type === 'header',
          left: false,
          right: false,
        },
        listeners: {
          start() {
            self.hfResizeActive = true;
          },
          // Во время драга меняется только сама копия: рост мастера сдвигал бы
          // копию под курсором, interactjs пересчитывал бы высоту от новой
          // позиции — обратная связь разгоняла все копии «на максимум».
          move(event: any) {
            event.target.style.minHeight = `${event.rect.height}px`;
          },
          // Итоговая высота применяется к мастеру один раз; пересборка
          // разделителей разнесёт её по остальным копиям.
          end(event: any) {
            self.hfResizeActive = false;
            const finalHeight = event.rect.height;
            const masterEl = document.getElementById(
              `html-editor--${type}-block`
            );
            if (masterEl) {
              masterEl.style.minHeight = `${finalHeight}px`;
            }
            self.headerFooterDirty = true;
            self.schedulePageBoundaries();
          },
        },
        modifiers: [
          interact.modifiers.restrictSize({ min: { width: 20, height: 20 } }),
        ],
        inertia: true,
      });
    };
    wireCloneResize('header');
    wireCloneResize('footer');
  }
  

  checkSelection(target?: any) {
    let self = this;
    if (target) {
      const px = `${Math.round(parseFloat(window.getComputedStyle(this.caretElement(target)).fontSize) || 14)}px`;
      // Размера может не быть в списке (заголовки) — показываем настоящий.
      self.selectedFontSize.set(
        self.fontSizeList.find((size) => size.lable === px) ?? { lable: px, value: null }
      );
    }

    let fontName = document.queryCommandValue('fontName');
    let colour = document.queryCommandValue('ForeColor');
    let backColour = document.queryCommandValue('backcolor');
    // let fontSize = document.queryCommandValue("FontSize");
    let fontWeight: any = document.queryCommandValue('bold');
    let italic: any = document.queryCommandValue('italic');
    let justifyCenter: any = document.queryCommandValue('justifyCenter');
    let justifyFull: any = document.queryCommandValue('justifyFull');
    let underLine: any = document.queryCommandValue('underLine');
    let justifyLeft: any = document.queryCommandValue('justifyLeft');
    let justifyRight: any = document.queryCommandValue('justifyRight');
    let subscript: any = document.queryCommandValue('subscript');
    let superscript: any = document.queryCommandValue('superscript');
    let strikeThrough: any = document.queryCommandValue('strikeThrough');

    let currentOrderedList: any =
      document.queryCommandValue('insertOrderedList');
    let currentUnorderedList: any = document.queryCommandValue(
      'insertUnorderedList'
    );
    let formatBlock: any = document.queryCommandValue('formatBlock');

    self.selectedParagraphFormat.set(
      self.paragraphFormatList.find((format) => format.tag === formatBlock) ??
        self.paragraphFormatList[0]
    );

    const family = (value: string) => value.split(',')[0].replace(/["']/g, '').trim();
    const font = self.fontFamilyList.find(
      (format) => family(format.value) === family(fontName)
    );
    if (font) {
      self.selectedFontFamily.set(font);
    }

    self.currentFontWeight.set(fontWeight === 'true');
    self.currentItalic.set(italic === 'true');
    self.currentUnderLine.set(underLine === 'true');
    self.currentStrikeThrough.set(strikeThrough === 'true');
    self.currentJustifyCenter.set(justifyCenter === 'true');
    self.currentJustifyLeft.set(justifyLeft === 'true');
    self.currentOrderedList.set(currentOrderedList === 'true');
    self.currentUnorderedList.set(currentUnorderedList === 'true');
    self.currentJustifyRight.set(justifyRight === 'true');
    self.currentColour.set(toHex(colour));
    self.currentBackColour.set(toHex(backColour));
  }

  moveCarret(element: any, flag?: any) {
    if (
      typeof window.getSelection != 'undefined' &&
      typeof document.createRange != 'undefined'
    ) {
      var range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      var sel = window.getSelection();
      sel!.removeAllRanges();
      sel!.addRange(range);
      // this.setFontSize(this.selectedFontSize.value);
      if (!flag) {
        this.checkSelection();
      }
    } else if (typeof (document.body as any).createTextRange != 'undefined') {
      var textRange = (document.body as any).createTextRange();
      textRange.moveToElementText(element);
      textRange.collapse(false);
      textRange.select();
      // this.setFontSize(this.selectedFontSize.value);
      if (!flag) {
        this.checkSelection();
      }
    }
  }

  dropItem(event: any) {
    const range = caretRangeAt(event.clientX, event.clientY);
    if (!range) {
      return;
    }
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    if (this.settleFieldCaret()) {
      this.insertField(this.selectedItem);
    }
  }

  /**
   * Ставит курсор туда, где поле станет частью текста: из другого поля — сразу
   * за него, с ручки высоты и краёв колонтитула — в конец его текста. Ручка видна
   * только при наведении, и поле внутри неё появлялось бы и пропадало вместе с ней.
   * false — в этом месте текста нет (картинка, промежуток между листами).
   */
  private settleFieldCaret(): boolean {
    const node = this.getSelectionStart() as Element | null;
    let chip: Element | null = null;
    for (let el = node; el; el = el.parentElement) {
      if (el.classList.contains('html-editor--chips-wrap')) {
        chip = el;
      }
    }
    if (chip) {
      const range = document.createRange();
      range.setStartAfter(chip);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const target = chip?.parentElement ?? node;
    const block = target?.closest(HEADER_FOOTER_SELECTOR);
    if (block && !target!.closest('.html-editor--content')) {
      const region = block.querySelector('.html-editor--content');
      if (region) {
        this.moveCarret(region, true);
      }
      return !!region;
    }
    return target?.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true';
  }

  /**
   * Вставка поля командой браузера, чтобы её можно было отменить.
   * Готовый чип вставлять нельзя: Chrome выносит нередактируемый элемент из
   * абзаца, а без пустого span впереди срезает и сам чип в списках и ячейках.
   * Поэтому вставляется заготовка, и оформление получает уже вставленный узел.
   */
  private insertChip(item: any, id: string): boolean {
    const template = document.createElement('template');
    template.innerHTML = this.getChipObject(item, id);
    const chip = template.content.querySelector('.html-editor--chips-wrap')!;
    const draft = document.createElement('span');
    draft.id = id;
    draft.textContent = item.name;
    document.execCommand('insertHTML', false, `<span></span>${draft.outerHTML}&nbsp;`);

    // Событие input внутри команды уже скопировало заготовку вместе с id в другие
    // экземпляры колонтитула, поэтому искать её можно только там, где курсор.
    const region = (this.getSelectionStart() as Element | null)?.closest('[contenteditable="true"]');
    const inserted = region?.querySelector<HTMLElement>(`[id="${id}"]`) ?? document.getElementById(id);
    if (!inserted) {
      return false;
    }
    inserted.removeAttribute('style');
    for (const { name, value } of Array.from(chip.attributes)) {
      inserted.setAttribute(name, value);
    }
    chip.querySelector('.html-editor--chips')!.replaceChildren(...Array.from(inserted.childNodes));
    inserted.append(...Array.from(chip.childNodes));
    return true;
  }

  pasteHtmlAtCaret(selectedItem: any, id: any, subject?: any) {
    var sel, range;
    if (selectedItem.type !== 'Detail') {
      if (window.getSelection) {
        // IE9 and non-IE
        sel = window.getSelection();
        if ((sel as any).getRangeAt && sel!.rangeCount) {
          range = sel!.getRangeAt(0);
          if (this.insertChip(selectedItem, id)) {
            return;
          }
          this.htmlItem = this.getChipObject(selectedItem, id);
          range.deleteContents();
          var el = document.createElement('div');
          el.innerHTML = this.htmlItem;
          var frag = document.createDocumentFragment(),
            node,
            lastNode;
          while ((node = el.firstChild)) {
            lastNode = frag.appendChild(node);
          }
          range.insertNode(frag);

          // Preserve the selection
          if (lastNode) {
            range = range.cloneRange();
            range.setStartAfter(lastNode);
            range.collapse(true);
            sel!.removeAllRanges();
            sel!.addRange(range);
          }
        }
      }
    }
  }
  pasteHtmlDateTimeAtCaret(selectedItem: any, id: any, subject?: any) {
    var sel, range;
    if (selectedItem.type !== 'Detail') {
      if (window.getSelection) {
        // IE9 and non-IE
        sel = window.getSelection();
        if ((sel as any).getRangeAt && sel!.rangeCount) {
          range = sel!.getRangeAt(0);
          range.deleteContents();
          var el = document.createElement('div');
          this.htmlItem = this.getChipObject(selectedItem, id, true);

          el.innerHTML = this.htmlItem;
          var frag = document.createDocumentFragment(),
            node,
            lastNode;
          while ((node = el.firstChild)) {
            lastNode = frag.appendChild(node);
          }
          range.insertNode(frag);

          // Preserve the selection
          if (lastNode) {
            range = range.cloneRange();
            range.setStartAfter(lastNode);
            range.collapse(true);
            sel!.removeAllRanges();
            sel!.addRange(range);
          }
        }
      }
    }
  }

  /** Кнопки управления строкой: выделить, добавить, удалить, рамки. */
  private tableRowControls(): string {
    return `
      <div class="html-editor--table-edit-rows">
        <div style="height: 30px" class="html-editor--table-edit-rows-item">
          <button class="html-editor--table-edit-rows-item-button"></button>
          <div class="html-editor--table-edit-separate-wrap">
            <div class="html-editor--table-edit-separate-indicator">
              <button class="html-editor--table-edit-separate-indicator-dot"></button>
              <button class="html-editor--table-edit-separate-indicator-button">+</button>
            </div>
          </div>
          <div style="position: relative; height: 100%; width: 0;">
            <button class="html-editor--table-edit-delete">x</button>
          </div>
        </div>
      </div>`;
  }

  /** Кнопки управления столбцом. */
  private tableColumnControls(colCount: number): string {
    return `
      <div class="html-editor--table-edit-columns">
        <div style="width: ${730 / colCount}px;" class="html-editor--table-edit-columns-item">
          <button class="html-editor--table-edit-columns-item-button"></button>
          <div class="html-editor--table-edit-separate-wrap">
            <div class="html-editor--table-edit-separate-indicator">
              <button class="html-editor--table-edit-separate-indicator-dot"></button>
              <button class="html-editor--table-edit-separate-indicator-button">+</button>
            </div>
          </div>
          <button class="html-editor--table-edit-delete">x</button>
        </div>
      </div>`;
  }

  generateTable(el: any, existTable?: Element) {
    let self = this;
    let id: any;
    let colCount: any;
    let rowCount: any;
    let cellSize = 50;

    if (!existTable) {
      self.tableCount++;
      el.stopPropagation();
      id = `${(~~(Math.random() * 1e8)).toString(16)}`;
      var tableHTML = `<div type="break" contenteditable="false"></div><div contenteditable="true" class="html-editor--inside-container"></div><div class="table-container" contenteditable="false" id="table-container-${id}"> <table id="table_resize_${id}" contenteditable="false" class="table">`;
      let tArr = el.srcElement.id.split('-');
      colCount = tArr[1];
      rowCount = tArr[2];
      for (var i = 0; i < +rowCount; i++) {
        if (i === 0) {
          tableHTML += '<tr>';
          for (var j = 1; j <= +colCount; j++) {
            if (j === 1) {
              tableHTML += `<td>
              ${this.tableRowControls()}
              ${this.tableColumnControls(colCount)}
              <div class="table-cell" >
                <div contenteditable="true" ></div>
              </div>
            </td>`;
            } else {
              tableHTML += getFirstTd(colCount);
              if (j === +colCount) {
                tableHTML += '</tr>';
              }
            }
          }
        } else {
          tableHTML += '<tr>';
          for (var j = 1; j <= +colCount; j++) {
            if (j === 1) {
              tableHTML += `
              <td>
                ${this.tableRowControls()}
                  <div class="table-cell" >
                    <div contenteditable="true" ></div>
                  </div>
              </td>`;
            } else {
              tableHTML += self.td;
              if (j === +colCount) {
                tableHTML += '</tr>';
              }
            }
          }
        }
      }
      tableHTML += `<div class="html-editor--table-edit">
      <button class="select-all" id="select-all-${id}"></button>
      </table>
      </div> <div contenteditable="true" class="html-editor--inside-container"></div>`;

      document.execCommand('insertHTML', false, tableHTML);
      this.showTableConstructor.set(false);
    } else {
      let tempParseArr = existTable.getAttribute('id')!.split('table_resize_');
      id = tempParseArr[tempParseArr.length - 1];
      rowCount = (existTable as any).rows.length;
      colCount = (existTable as any).rows[0].cells.length;
    }
    var th_width;

    let container: HTMLElement | null, table: any, table_th;

    function selectCell(event: any) {
      let existButtons = (table as any).getElementsByClassName(
        'html-editor--table-edit-delete show'
      );
      if (existButtons.length) {
        for (const iterator of existButtons) {
          iterator.classList.remove('show');
        }
      }

      if ((window.event as any).shiftKey) {
        findCell(event.target, 'end');
        self.maxRowIndex = Math.max(
          self.endSelectedRowIndex,
          self.startSelectedRowIndex
        );
        self.maxCellIndex = Math.max(
          self.endSelectedCellIndex,
          self.startSelectedCellIndex
        );
        self.minRowIndex = Math.min(
          self.endSelectedRowIndex,
          self.startSelectedRowIndex
        );
        self.minCellIndex = Math.min(
          self.endSelectedCellIndex,
          self.startSelectedCellIndex
        );
        clearCells(table);
        selectCells(table);
      } else {
        self.old_startSelectedCellIndex = self.startSelectedCellIndex;
        self.old_startSelectedRowIndex = self.startSelectedRowIndex;
        findCell(event.target, 'start');
        self.minRowIndex = self.maxRowIndex = self.startSelectedRowIndex;
        self.minCellIndex = self.maxCellIndex = self.startSelectedCellIndex;
        clearCells(table);

        self.shearCol = {};
        for (
          let index = 0;
          index < (table as any).rows[self.startSelectedRowIndex].cells.length;
          index++
        ) {
          if (index < self.startSelectedCellIndex) {
            const cell = (table as any).rows[self.startSelectedRowIndex].cells[
              index
            ];
            let colspan = +cell.getAttribute('colspan');
            if (colspan > 1) {
              self.shearCol[self.startSelectedRowIndex] = colspan - 1;
            }
          }
        }

        (table as any).rows[self.startSelectedRowIndex].cells[
          self.startSelectedCellIndex
        ].classList.add('active');

      }
      activate();
    }
    function selectedRange(): CellRange {
      return {
        minRow: self.minRowIndex,
        minCol: self.minCellIndex,
        maxRow: self.maxRowIndex,
        maxCol: self.maxCellIndex,
      };
    }

    /** Границы выделенной ячейки с учётом объединения. */
    function endOfCell(table: any): CellRange {
      const row = self.endSelectedRowIndex;
      const col = self.endSelectedCellIndex;
      return mergedRange(table, { minRow: row, minCol: col, maxRow: row, maxCol: col });
    }

    /** После Merge и Split выделена первая ячейка области. */
    function selectFirstCell(table: any) {
      const { minRow, minCol } = mergedRange(table, selectedRange());
      self.startSelectedRowIndex = self.endSelectedRowIndex = minRow;
      self.startSelectedCellIndex = self.endSelectedCellIndex = minCol;
      self.minRowIndex = self.maxRowIndex = minRow;
      self.minCellIndex = self.maxCellIndex = minCol;
      clearCells(table);
      const cell = table.rows[minRow].cells[minCol];
      cell.classList.add('active');
      const handle = cell.querySelector('.html-editor--table-edit-columns-item-button');
      if (handle) {
        handle.style.width =
          cell.colSpan > 1 ? `${cell.getBoundingClientRect().width - 1}px` : '';
      }
      self.refreshPanel();
    }

    function selectCells(table: any, type?: any, line?: any) {
      self.blockAddCol = false;
      self.blockAddRow = false;
      switch (type) {
        case 'column':
          self.minRowIndex = 0;
          self.maxRowIndex = rowCount - 1;
          self.minCellIndex = self.startSelectedCellIndex;
          self.maxCellIndex = self.startSelectedCellIndex;
          break;
        case 'row':
          self.minRowIndex = self.startSelectedRowIndex;
          self.maxRowIndex = self.startSelectedRowIndex;
          self.minCellIndex = 0;
          self.maxCellIndex = colCount - 1;
          break;
        case 'all':
          self.minRowIndex = 0;
          self.maxRowIndex = rowCount - 1;
          self.minCellIndex = 0;
          self.maxCellIndex = colCount - 1;
          break;
        default:
          break;
      }

      for (
        let indexRow = self.minRowIndex;
        indexRow <= self.maxRowIndex;
        indexRow++
      ) {
        for (
          let indexCell = self.minCellIndex;
          indexCell <= self.maxCellIndex;
          indexCell++
        ) {
          switch (line) {
            case 'horizontal':
              (table as any).rows[indexRow].cells[indexCell].classList.add(
                'active-border-horizontal'
              );
              if ((table as any).rows[indexRow + 1]) {
                let cssDisplayRow = window
                  .getComputedStyle(
                    (table as any).rows[indexRow + 1].cells[indexCell],
                    null
                  )
                  .getPropertyValue('display');
                if (cssDisplayRow == 'none') {
                  self.blockAddRow = true;
                }
              }
              break;
            case 'vertical':
              if ((table as any).rows[indexRow].cells[indexCell + 1]) {
                let cssDisplayCol = window
                  .getComputedStyle(
                    (table as any).rows[indexRow].cells[indexCell + 1],
                    null
                  )
                  .getPropertyValue('display');
                if (cssDisplayCol == 'none') {
                  self.blockAddCol = true;
                }
              }
              (table as any).rows[indexRow].cells[indexCell].classList.add(
                'active-border-vertical'
              );
              break;
            default:
              (table as any).rows[indexRow].cells[indexCell].classList.add(
                'active'
              );
              break;
          }
        }
      }
    }

    function addRow(table: any, index: any) {
      let newRow = (table as any).insertRow(index + 1);
      for (let i = 0; i < colCount; i++) {
        if (i === 0) {
          newRow.insertAdjacentHTML(
            'beforeend',
            `
          <td>
            ${self.tableRowControls()}
              <div class="table-cell" >
                <div contenteditable="true" ></div>
              </div>
          </td>`
          );
        } else {
          newRow.insertAdjacentHTML('beforeend', self.td);
        }
      }
      rowCount++;
      extendMergedRows(table, index + 1);
      initRowColButtonsEvents(newRow, table);
      initCellEvents(newRow);
      if (index < 0) {
        moveColumnControls(table.rows[1], newRow);
      }
      self.resizableGrid(table, true);
    }

    function addColumn(table: any, index: any) {
      let table_tr = table.getElementsByTagName('tr');

      for (let i = 0; i < table_tr.length; i++) {
        let new_cell = table_tr[i].insertCell(index + 1);
        if (i === 0) {
          new_cell.insertAdjacentHTML('beforeend', getFirstTd(colCount));
        } else {
          new_cell.insertAdjacentHTML('beforeend', self.td);
        }
        initRowColButtonsEvents(new_cell, table);
        initCellEvents(new_cell);

        if (existTable) {
          table_th = (existTable as any).rows[0].getElementsByTagName('td');
        } else {
          table_th = (table as any).rows[0].getElementsByTagName('td');
        }
        setTdWidth(table);
        self.resizableGrid(table);
      }
      extendMergedColumns(table, index + 1);
      colCount++;
      if (index < 0) {
        // Ручки строк живут в первой ячейке строки.
        for (const row of table.rows) {
          const controls = row.cells[1].querySelector('.html-editor--table-edit-rows');
          if (controls) {
            row.cells[0].prepend(controls);
          }
        }
      }
    }

    /** Ручки и ширина столбцов живут в первой строке таблицы. */
    function moveColumnControls(from: HTMLTableRowElement, to: HTMLTableRowElement) {
      Array.from(from.cells).forEach((cell, i) => {
        const controls = cell.querySelector('.html-editor--table-edit-columns');
        if (controls) {
          to.cells[i].prepend(controls);
        }
        cell.querySelectorAll('.resize-element').forEach((el) => el.remove());
        to.cells[i].style.width = cell.style.width;
        cell.style.width = '';
      });
    }

    const tools: TableTools = {
      get table() {
        return table;
      },
      range: selectedRange,
      select(cell) {
        self.startSelectedRowIndex = self.endSelectedRowIndex = (cell.parentElement as HTMLTableRowElement).rowIndex;
        self.startSelectedCellIndex = self.endSelectedCellIndex = cell.cellIndex;
        self.minRowIndex = self.maxRowIndex = self.startSelectedRowIndex;
        self.minCellIndex = self.maxCellIndex = self.startSelectedCellIndex;
        clearCells(table);
        cell.classList.add('active');
        activate();
      },
      addRow(below) {
        const cell = currentCell();
        const area = endOfCell(table);
        addRow(table, below ? area.maxRow : area.minRow - 1);
        tools.select(cell);
      },
      addColumn(right) {
        const cell = currentCell();
        const area = endOfCell(table);
        addColumn(table, right ? area.maxCol : area.minCol - 1);
        tools.select(cell);
      },
      merge() {
        if (mergeCells(table, selectedRange())) {
          selectFirstCell(table);
        }
      },
      split() {
        if (splitCells(table, selectedRange())) {
          selectFirstCell(table);
        }
      },
      remove() {
        container!.remove();
      },
    };

    function currentCell(): HTMLTableCellElement {
      return table.rows[self.startSelectedRowIndex].cells[self.startSelectedCellIndex];
    }

    /** Делает таблицу текущей: её ручки видны, панель показывает её настройки. */
    function activate() {
      const host: HTMLElement = self.editableContainer.nativeElement;
      host.querySelectorAll('.table-container').forEach((el) => {
        el.classList.toggle('html-editor--hide-actions', el !== container);
        el.classList.toggle('over-index', el === container);
      });
      self.selectedTable = null;
      self.selectedTableId = table.id;
      self.activeTable = tools;
      self.panel.set('table');
      self.refreshPanel();
      self.selectObject({ kind: 'table', element: container as HTMLElement });
    }

    function findCell(element: any, type: any) {
      let cell;
      let row;

      if (element) {
        switch (element.tagName) {
          case 'TD':
          case 'TH':
            cell = element.cellIndex;
            switch (type) {
              case 'start':
                self.startSelectedCellIndex = cell;
                self.endSelectedCellIndex = cell;
                break;
              case 'end':
                self.endSelectedCellIndex = cell;
                break;
              default:
                break;
            }
            findCell(element.parentElement, type);
            break;
          case 'TR':
            row = element.rowIndex;
            switch (type) {
              case 'start':
                self.startSelectedRowIndex = row;
                self.endSelectedRowIndex = row;
                break;
              case 'end':
                self.endSelectedRowIndex = row;
                break;
              default:
                break;
            }
            break;
          default:
            findCell(element.parentElement, type);
            break;
        }
      }
    }

    function clearCells(table: any) {
      if (
        (self.startSelectedRowIndex || self.startSelectedRowIndex == 0) &&
        (self.startSelectedCellIndex || self.startSelectedCellIndex == 0)
      ) {
        for (const row of (table as any).rows) {
          for (const cell of row.cells) {
            cell.classList.remove('active');
          }
        }
      }

    }

    function initRowColButtonsEvents(htmlBlock: any, table: any) {
      let cols = htmlBlock.getElementsByClassName(
        'html-editor--table-edit-columns'
      );
      let rows = htmlBlock.getElementsByClassName(
        'html-editor--table-edit-rows'
      );
      function colAddButtonClick(event: any) {
        if (!self.blockAddCol) {
          findCell(event.target, 'start');

          addColumn(table, self.startSelectedCellIndex);
        }
      }

      for (const col of cols) {
        let colButton = col.getElementsByClassName(
          'html-editor--table-edit-columns-item-button'
        )[0];
        let colAddButton = col.getElementsByClassName(
          'html-editor--table-edit-separate-indicator-button'
        )[0];

        colAddButton.addEventListener('mouseenter', function (event: any) {
          self.blockAddCol = false;
          findCell(event.target, 'start');
          selectCells(table, 'column', 'vertical');
          if (self.blockAddCol) {
            colAddButton.classList.add('cursor-ds');
          }
        });

        colAddButton.addEventListener('mouseleave', function (event: any) {
          let existLines = table.getElementsByClassName(
            'active-border-vertical'
          );
          if (existLines.length) {
            while (existLines.length) {
              existLines[0].classList.remove('active-border-vertical');
            }
          }
          colAddButton.classList.remove('cursor-ds');
          self.blockAddCol = false;
        });

        colAddButton.removeEventListener('click', colAddButtonClick);
        colAddButton.addEventListener('click', colAddButtonClick);

        colButton.addEventListener('click', function (event: any) {
          let existButtons = table.getElementsByClassName(
            'html-editor--table-edit-delete show'
          );
          if (existButtons.length) {
            for (const iterator of existButtons) {
              iterator.classList.remove('show');
            }
          }

          col
            .getElementsByClassName('html-editor--table-edit-delete')[0]
            .classList.add('show');
          clearCells(table);
          findCell(event.target, 'start');
          selectCells(table, 'column');
          activate();
        });

        let deleteButton = col.getElementsByClassName(
          'html-editor--table-edit-delete'
        )[0];
        deleteButton.addEventListener('mouseenter', function (event: any) {
          self.checkBlockCol(table, rowCount);
          if (self.blockAddCol) {
            deleteButton.classList.add('cursor-ds');
          } else {
            self.showRemovedTD(table);
          }
        });
        deleteButton.addEventListener('mouseleave', function (event: any) {
          if (self.blockAddCol) {
            deleteButton.classList.remove('cursor-ds');
            self.blockAddCol = false;
          } else {
            self.showRemovedTD(table);
          }
        });
        deleteButton.addEventListener('click', function (event: any) {
          if (!self.blockAddCol) {
            findCell(event.target, 'start');
            deleteColumn(table);
          }
        });
      }
      function rowAddButtonClick(event: any) {
        if (!self.blockAddRow) {
          findCell(event.target, 'start');
          addRow(table, self.startSelectedRowIndex);
        }
      }

      for (const row of rows) {
        let rowButton = row.getElementsByClassName(
          'html-editor--table-edit-rows-item-button'
        )[0];
        let rowAddButton = row.getElementsByClassName(
          'html-editor--table-edit-separate-indicator-button'
        )[0];

        rowAddButton.addEventListener('mouseenter', function (event: any) {
          self.blockAddRow = false;
          findCell(event.target, 'start');
          selectCells(table, 'row', 'horizontal');
          if (self.blockAddRow) {
            rowAddButton.classList.add('cursor-ds');
          }
        });

        rowAddButton.addEventListener('mouseleave', function (event: any) {
          let existLines = table.getElementsByClassName(
            'active-border-horizontal'
          );
          if (existLines.length) {
            while (existLines.length) {
              existLines[0].classList.remove('active-border-horizontal');
            }
          }
          rowAddButton.classList.remove('cursor-ds');
          self.blockAddRow = false;
        });

        rowAddButton.removeEventListener('click', rowAddButtonClick);
        rowAddButton.addEventListener('click', rowAddButtonClick);

        rowButton.addEventListener('click', function (event: any) {
          let existButtons = table.getElementsByClassName(
            'html-editor--table-edit-delete show'
          );
          if (existButtons.length) {
            for (const iterator of existButtons) {
              iterator.classList.remove('show');
            }
          }

          row
            .getElementsByClassName('html-editor--table-edit-delete')[0]
            .classList.add('show');
          clearCells(table);
          findCell(event.target, 'start');
          selectCells(table, 'row');
          activate();
        });

        let deleteButton = row.getElementsByClassName(
          'html-editor--table-edit-delete'
        )[0];
        deleteButton.addEventListener('mouseenter', function (event: any) {
          self.checkBlockRow(table, colCount);
          if (self.blockAddRow) {
            deleteButton.classList.add('cursor-ds');
          } else {
            self.showRemovedTD(table);
          }
        });
        deleteButton.addEventListener('mouseleave', function (event: any) {
          if (self.blockAddRow) {
            deleteButton.classList.remove('cursor-ds');
            self.blockAddRow = false;
          } else {
            self.showRemovedTD(table);
          }
        });
        deleteButton.addEventListener('click', function (event: any) {
          if (!self.blockAddRow) {
            findCell(event.target, 'start');
            deleteRow(table);
          }
        });
      }
    }

    function deleteRow(table: any) {
      if (rowCount === 1) {
        self
          .findHTMLElementById('table-container', 'table-container-' + id)!
          .remove();
      } else {
        table.deleteRow(self.startSelectedRowIndex);
        rowCount--;
        if (self.startSelectedRowIndex === 0) {
          for (const cell of (table as any).rows[0].cells) {
            cell.insertAdjacentHTML(
              'afterbegin',
              `
            <div class="html-editor--table-edit-columns">
            <div class="html-editor--table-edit-columns-item">
              <button class="html-editor--table-edit-columns-item-button"></button>
                <div class="html-editor--table-edit-separate-wrap">
                  <div class="html-editor--table-edit-separate-indicator">
                      <button class="html-editor--table-edit-separate-indicator-dot"></button>
                      <button class="html-editor--table-edit-separate-indicator-button">
                        +
                      </button>
                  </div>
                </div>
                <button class="html-editor--table-edit-delete">
                    x
                </button>
            </div>
            </div>`
            );
          }
          initRowColButtonsEvents((table as any).rows[0], table);
        }
      }
    }

    function deleteColumn(table: any) {
      if (colCount === 1) {
        self
          .findHTMLElementById('table-container', 'table-container-' + id)!
          .remove();
      } else {
        let table_tr = table.getElementsByTagName('tr');

        for (let i = 0; i < table_tr.length; i++) {
          const tr = table_tr[i];
          tr.deleteCell(self.startSelectedCellIndex);
          if (self.startSelectedCellIndex === 0) {
            if (i === 0) {
              tr.cells[0].insertAdjacentHTML(
                'afterbegin',
                `
              <div class="html-editor--table-edit-rows">
              <div style="height: 30px" class="html-editor--table-edit-rows-item">
                <button class="html-editor--table-edit-rows-item-button"></button>
                <div class="html-editor--table-edit-separate-wrap">
                    <div class="html-editor--table-edit-separate-indicator">
                        <button class="html-editor--table-edit-separate-indicator-dot"></button>
                        <button class="html-editor--table-edit-separate-indicator-button">
                            +
                        </button>
                    </div>
                </div>
                <div style="position: relative; height: 100%; width: 0;">
                  <button class="html-editor--table-edit-delete">
                    x
                  </button>
                </div>
              </div>
              </div>
              <div class="html-editor--table-edit-columns">
              <div class="html-editor--table-edit-columns-item">
                  <button class="html-editor--table-edit-columns-item-button"></button>
                    <div class="html-editor--table-edit-separate-wrap">
                        <div class="html-editor--table-edit-separate-indicator">
                            <button class="html-editor--table-edit-separate-indicator-dot"></button>
                            <button class="html-editor--table-edit-separate-indicator-button">
                              +
                            </button>
                        </div>
                      </div>
                      <button class="html-editor--table-edit-delete">
                          x
                      </button>
                  </div>
                  </div>
              </div>`
              );
            } else {
              tr.cells[0].insertAdjacentHTML(
                'afterbegin',
                `
              <div class="html-editor--table-edit-rows">
              <div style="height: 30px" class="html-editor--table-edit-rows-item">
                  <button class="html-editor--table-edit-rows-item-button"></button>
                  <div class="html-editor--table-edit-separate-wrap">
                      <div class="html-editor--table-edit-separate-indicator">
                          <button class="html-editor--table-edit-separate-indicator-dot"></button>
                          <button class="html-editor--table-edit-separate-indicator-button">
                              +
                          </button>
                      </div>
                  </div>
                  <div style="position: relative; height: 100%; width: 0;">
                    <button class="html-editor--table-edit-delete">
                      x
                    </button>
                  </div>
              </div>
              </div>
            `
              );
            }
            initRowColButtonsEvents(tr.cells[0], table);
          }
        }
        colCount--;
      }
    }

    function initCellEvents(table: any) {
      let cells = table.getElementsByClassName('table-cell');

      for (let i = 0; i < cells.length; i++) {
        const element = cells[i];
        element.addEventListener('click', function (event: any) {
          selectCell(event);
        });
        element.addEventListener('keydown', function (event: any) {
          if (event.key !== 'Shift') {
            let elementHeight = element.getBoundingClientRect().height - 1;
            if (cellSize !== elementHeight) {
              changeCellsSizeInRow(event, element);
            }
          }
        });
        element.addEventListener('keyup', function (event: any) {
          if (event.key !== 'Shift') {
            changeCellsSizeInRow(event, element);
          }
        });
        element.addEventListener('drop', function (event: any) {
          setTimeout(() => {
            changeCellsSizeInRow(event, element);
          }, 500);
        });
      }
    }

    function changeCellsSizeInRow(event: any, element: any) {
      findCell(event.target, 'start');
      let elementHeight = element.getBoundingClientRect().height - 1;
      if (cellSize !== elementHeight) {
        for (
          let j = 0;
          j < (table as any).rows[self.startSelectedRowIndex].cells.length;
          j++
        ) {
          const cell = (table as any).rows[self.startSelectedRowIndex].cells[j];
          if (j !== self.startSelectedCellIndex) {
            cell.getElementsByClassName('table-cell')[0].style.minHeight =
              elementHeight + 'px';
          }
        }
      }
    }

    function setTdWidth(table: any) {
      var elm_bound = table.getBoundingClientRect();
      var table_wt = elm_bound.width;
      var th_length: any = table_th.length;
      th_width = table_wt / th_length;
      self.colWidth = th_width;
    }

    function getFirstTd(colCount: any) {
      return `<td>
      ${self.tableColumnControls(colCount)}
        <div class="table-cell" >
          <div contenteditable="true" ></div>
        </div>
      </td>`;
    }

    const wireTable = () => {
      container = self.findHTMLElementById(
        'table-container',
        'table-container-' + id
      );

      table = self.findHTMLElementById('table', 'table_resize_' + id);
      if (existTable) {
        table_th = (existTable as any).rows[0].getElementsByTagName('td');
      } else {
        table_th = (table as any).rows[0].getElementsByTagName('td');
      }

      container!.style.position = 'relative';

      let selectAllButton = self.findHTMLElementById(
        'select-all',
        'select-all-' + id
      );
      selectAllButton!.addEventListener('click', function () {
        selectCells(table, 'all');
        activate();
        self.selectedTable = id;
        let deleteColumnsButtons =
          self.editableContainer.nativeElement.getElementsByClassName(
            'html-editor--table-edit-delete show'
          );
        for (let index = 0; index < deleteColumnsButtons.length; index++) {
          const element = deleteColumnsButtons[index];
          element.classList.remove('show');
        }
      });

      self.tables.set(table.id, tools);
      self.clickOutsideList.push({
        element: container,
        elementId: 'table-container-' + id,
        toDo: function () {
          self.leaveTable(tools);
          let tableContainer = self.findHTMLElementById(
            'table-container',
            'table-container-' + id
          );
          if (tableContainer) {
            tableContainer.classList.remove('over-index');
            tableContainer.classList.add('html-editor--hide-actions');
            let allActiveTDs = tableContainer.querySelectorAll('td.active');
            allActiveTDs.forEach((actTD: any) => {
              (actTD as HTMLElement).classList.remove('active');
            });
          }
        },
      });

      initRowColButtonsEvents(table, table);
      initCellEvents(table);
      setTdWidth(table);
      self.resizableGrid(table, !!existTable);

      table!.addEventListener(
        'click',
        function (event: any) {
          if (self.clickOutsideList.length) {
            self.clickOutsideList.map((item) => {
              if (!item.element.contains(event.target)) {
                item.toDo();
              }
            });
          }
        },
        true
      );
    };
    if (existTable) {
      wireTable();
    } else {
      // Сразу, без задержки: иначе быстрый набор попадёт под таблицу.
      wireTable();
      table.classList.add('header-row');
      const cell: HTMLTableCellElement = table.rows[0].cells[0];
      const field = cell.querySelector<HTMLElement>('[contenteditable="true"]')!;
      field.focus({ preventScroll: true });
      self.moveCarretToStart(field);
      tools.select(cell);
    }
  }

  generatecol6(value: any) {
    let col1, col2, col3, col3Html;
    let id = `row-${(~~(Math.random() * 1e8)).toString(16)}`;

    switch (value) {
      case '1:1':
        col1 = 'layout-col html-editor--col-6';
        col2 = 'layout-col html-editor--col-6';
        break;
      case '1:3':
        col1 = 'layout-col html-editor--col-3';
        col2 = 'layout-col html-editor--col-9';
        break;
      case '3:1':
        col1 = 'layout-col html-editor--col-9';
        col2 = 'layout-col html-editor--col-3';
        break;
      case '1:1:1':
        col1 = 'layout-col html-editor--col-4';
        col2 = 'layout-col html-editor--col-4';
        col3 = 'layout-col html-editor--col-4';
        break;
      case '1:2:1':
        col1 = 'layout-col html-editor--col-3';
        col2 = 'layout-col html-editor--col-6';
        col3 = 'layout-col html-editor--col-3';
        break;
    }

    col3Html = `
      <div id="${
        id + '-column-3'
      }" class="${col3} m-l-20" contenteditable="false">
        <div class="marker-l row-marker"></div>
        <div contenteditable="true" class="html-editor--content">
          <div class="html-editor--inside-container"></div>
        </div>
        </div>
      `;

    var col = `
          <div contenteditable="true" class="html-editor--inside-container"></div>
          <div class="html-editor--row pos-r" id="${id}" type="${value}">
            <div id="${
              id + '-column-1'
            }" class="${col1}" contenteditable="false">
              <div class="marker-r row-marker"></div>
              <div contenteditable="true" class="html-editor--content">
              <div class="html-editor--inside-container"></div>
            </div>
          </div>
          <div id="${
            id + '-column-2'
          }" class="${col2} m-l-20" contenteditable="false">
            <div class="marker-l row-marker"></div>
            <div contenteditable="true" class="html-editor--content">
              <div class="html-editor--inside-container"></div>
            </div>
          </div>
          ${col3 ? col3Html : ''}
        </div>

        <div contenteditable="true" class="html-editor--inside-container"></div>`;
    document.execCommand('insertHTML', false, col);
    this.wireColumns(id, value);
  }

  private wireColumns(id: string, value: string | null) {
    const self = this;
    let column1 = document.getElementById(id + '-column-1');
    let column2 = document.getElementById(id + '-column-2');
    let column3 = document.getElementById(id + '-column-3');
    self.setInteract(id, 'column-1', column1, column2, column3, value);
    self.setInteract(id, 'column-2', column1, column2, column3, value);
    if (column3) {
      self.setInteract(id, 'column-3', column1, column2, column3, value);
    }
  }

  generateHeaderFooter(type: any) {
    let id = `html-editor--${type}-block`;
    let parent = document.getElementById('edit-wrap');
    let checkHeader = document.getElementById(id);
    if (!checkHeader) {
      let marker;
      if (type === 'header') {
        marker = `<div class="marker-b header-marker" contenteditable="false" ></div>`;
      } else {
        marker = `<div class="marker-t footer-marker" contenteditable="false" ></div>`;
      }

      var header = `
            <div class="html-editor--header-block pos-r" type="header" id="${id}">
              <div id="${
                id + '-column-1'
              }" class="layout-col" style="width:100%; padding:0; height:fit-content" contenteditable="false">
                <div contenteditable="true" class="html-editor--content" style="text-align: center;">
                  Your Document Title
                </div>
                </div>
              ${marker}
            </div>`;
      var footer = `
            <div class="html-editor--${type}-block p-d-flex pos-r" type="footer" id="${id}">
              <div id="${
                id + '-column-1'
              }" class="layout-col" style="width:100%; padding:0; height:fit-content" contenteditable="false">
                <div contenteditable="true" class="html-editor--content" style="text-align: center;">
                  Your Document Footer
                </div>
              </div>
              ${marker}
            </div>`;
      if (type === 'header') {
        parent!.insertAdjacentHTML('afterbegin', header);
      } else {
        parent!.insertAdjacentHTML('beforeend', footer);
      }
      this.syncHeaderFooterFlags();
      this.wireHeaderFooter(type);
      // Копии на остальных листах.
      this.headerFooterDirty = true;
      this.schedulePageBoundaries();
    }
  }

  private wireHeaderFooter(type: 'header' | 'footer') {
    const self = this;
    const id = `html-editor--${type}-block`;
    const headerFooterClick = () => this.selectHeaderFooter(type);
    function keyPressEvent(this: any, event: any) {
      let blockType = this.getAttribute('type');
      let element = document.getElementById(
        `html-editor--${blockType}-block`
      );
      let child = document.getElementById(
        `html-editor--${blockType}-block-column-1`
      );
      if (
        child!.getBoundingClientRect().height >
        element!.getBoundingClientRect().height - 40
      ) {
        element!.style.setProperty('min-height', 'fit-content');
      }
    }
    self
      .findHTMLElementById(`html-editor--${type}-block`, id)!
      .removeEventListener('click', headerFooterClick, true);
    self
      .findHTMLElementById(`html-editor--${type}-block`, id)!
      .addEventListener('click', headerFooterClick, true);
    self
      .findHTMLElementById(`html-editor--${type}-block`, id)!
      .removeEventListener('keypress', keyPressEvent, true);
    self
      .findHTMLElementById(`html-editor--${type}-block`, id)!
      .addEventListener('keypress', keyPressEvent, true);

    self.clickOutsideList = self.clickOutsideList.filter((el) => {
      if (el.elementId !== `html-editor--${type}-block`) {
        return true;
      }
      return false;
    });
    if (!this.checkClickOutsideElement(id)) {
      self.clickOutsideList.push({
        element: self.findHTMLElementById(`html-editor--${type}-block`, id),
        elementId: id,
        toDo: function () {
          if (self.panel() === type) {
            self.selectHeaderFooter(null);
          }
          if (!document.getElementById(id)) {
            self.clickOutsideList = self.clickOutsideList.filter((item) => item.elementId !== id);
          }
        },
      });
    }
    self.setResize(id);
  }

  /** Окно ссылки: новая из выделения или правка той, где стоит курсор. */
  createLink() {
    const selection = window.getSelection();
    const host: HTMLElement = this.editableContainer.nativeElement;
    if (!selection?.rangeCount || !host.contains(selection.anchorNode)) {
      const block = this.caretBlock();
      if (!block || !selection) {
        return;
      }
      this.moveCarret(block, true);
    }
    const range = selection!.getRangeAt(0).cloneRange();
    const link = (this.getSelectionStart() as Element | null)?.closest('a') ?? null;
    if (link && range.collapsed) {
      range.selectNodeContents(link);
    }
    // Двойной щелчок в Windows выделяет слово вместе с пробелом после него.
    const end = range.endContainer;
    while (
      end instanceof Text &&
      range.endOffset > 0 &&
      !range.collapsed &&
      /\s/.test(end.data[range.endOffset - 1])
    ) {
      range.setEnd(end, range.endOffset - 1);
    }
    const text = range.toString().replace(/\s+/g, ' ').trim();

    this.dialog
      .open<LinkDialogComponent, LinkDialogData, LinkDialogResult>(LinkDialogComponent, {
        data: { text, url: link?.getAttribute('href') ?? '', editing: !!link },
        restoreFocus: false,
      })
      .afterClosed()
      .subscribe((result) => {
        if (!range.startContainer.isConnected) {
          return;
        }
        const select = () => {
          selection!.removeAllRanges();
          selection!.addRange(range);
        };
        range.startContainer.parentElement
          ?.closest<HTMLElement>('[contenteditable="true"]')
          ?.focus({ preventScroll: true });
        select();
        if (!result) {
          return;
        }
        if (result === 'remove') {
          document.execCommand('unlink');
        } else if (text && result.text === text) {
          // Текст не менялся: createLink сохраняет его оформление.
          document.execCommand('createLink', false, result.url);
        } else {
          if (link?.isConnected) {
            range.selectNode(link);
            select();
          }
          document.execCommand(
            'insertHTML',
            false,
            `<a href="${escapeHtml(result.url)}">${escapeHtml(result.text)}</a>`
          );
        }
      });
  }

  readImg() {
    this.moveCarret(this.nodeWithCarret);
    let self = this;
    let id = `f${(~~(Math.random() * 1e8)).toString(16)}`;

    let img =
      `
          <div id='${
            self.imgContainerId + id
          }' class="img-wrap df img-container" contenteditable="false" style="height: fit-content">
          <div class="pos-r max-full" >
              <img draggable="false" class='image img' id="${
                self.imgContainerId + id
              }_imgBox" src="` +
      escapeHtml(self.selectedAssetsImg) +
      `">
            <div class="marker-b img-marker"></div>
            <div class="marker-b-r img-marker"></div>
            <div class="marker-r img-marker"></div>
          </div>
        </div>
        <div class="html-editor--inside-container" contenteditable="true"></div>
        `;
    document.execCommand('insertHTML', false, img);

    this.wireMedia(self.imgContainerId + id);
    this.showDialog = false;
    this.nodeWithCarret = null;
  }

  /** Ресайз картинки или видео. */
  private wireMedia(containerId: string) {
    const self = this;
    const isVideo = !!this.findHTMLElementById('youtube-box', containerId);
    const minSize = isVideo ? 100 : 20;
    interact(`#${containerId}${isVideo ? '' : '_imgBox'}`).resizable({
      edges: { left: false, right: true, bottom: true, top: false },

      listeners: {
        move(event) {
          var target = event.target;
          var x = parseFloat(target.getAttribute('data-x')) || 0;
          var y = parseFloat(target.getAttribute('data-y')) || 0;
          target.style.width = event.rect.width + 'px';
          target.style.height = event.rect.height + 'px';
          x += event.deltaRect.left;
          y += event.deltaRect.top;
          target.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        },
      },
      modifiers: [
        interact.modifiers.restrictSize({
          min: { width: minSize, height: minSize },
        }),
      ],

      inertia: true,
    });

  }

  clickOutsideElement() {
    let self = this;
    document.addEventListener('click', function (event: any) {
      // Панель настроек и нижний тулбар работают с тем, что выделено.
      if (event.target.className !== 'select-all' && !event.target.closest?.(SELECTION_UI)) {
        if (!self.editableContainer.nativeElement.contains(event.target)) {
          self.selectObject(null);
        }
        if (self.clickOutsideList.length) {
          self.clickOutsideList.map((item) => {
            // Копии колонтитулов — тот же логический элемент, что и мастер:
            // клик в копии header не «снаружи» мастера header (иначе панель
            // инструментов на копии закрывалась бы этим же кликом).
            if (
              (item.elementId === 'html-editor--header-block' &&
                event.target.closest?.('[data-hf-clone="header"]')) ||
              (item.elementId === 'html-editor--footer-block' &&
                event.target.closest?.('[data-hf-clone="footer"]'))
            ) {
              return;
            }
            if (!item.element.contains(event.target)) {
              if (item.parentElement) {
                if (!item.parentElement.contains(event.target)) {
                  item.toDo();
                }
              } else {
                item.toDo();
              }
            }
          });
        }
      }
    });
  }

  /** Разметка поля. Его настройки открывает полоса кнопок, в самом поле их нет. */
  getChipObject(item: any, id: any, headerChips?: any) {
    return `
      <span></span>
      <span class="html-editor--chips-wrap" ${headerChips ? 'header' : 'template'}-var="${item.key}" id="${id}" contenteditable="false">
          <span class="html-editor--chips" style="font-size: 14px;">${item.name}</span>
      </span>&nbsp`;
  }

  showRemovedTD(table: any) {
    let activeTds = table.querySelectorAll('td.active');
    for (let index = 0; index < activeTds.length; index++) {
      const element = activeTds[index];
      element.classList.toggle('to_remove');
    }
  }

  /** Раскладка колонок: содержимое и настройка рамки сохраняются. */
  setColumnsLayout(type: string) {
    const row = this.object?.kind === 'columns' ? this.object.element : null;
    const [first, second, third] = COLUMN_CLASSES[type] ?? [];
    if (!row || !first) {
      return;
    }
    const { id } = row;
    const column = (n: number) => this.findHTMLElementById('layout-col', `${id}-column-${n}`);
    const l1 = column(1);
    const l2 = column(2);
    const border = l1.classList.contains('toogle-layout-border') ? ' toogle-layout-border' : '';
    row.setAttribute('type', type);
    l1.removeAttribute('style');
    l1.className = `layout-col ${first}${border}`;
    l2.removeAttribute('style');
    l2.className = `layout-col ${second} m-l-20${border}`;
    const l3 = this.updateThirdColumn(id, third ? `${third}${border}` : null);
    for (const name of ['column-1', 'column-2', 'column-3']) {
      this.setInteract(id, name, l1, l2, l3, type);
    }
    this.refreshObject();
  }

  toggleColumnsBorder() {
    const columns = Array.from(this.object?.element.querySelectorAll(':scope > .layout-col') ?? []);
    const hide = !columns[0]?.classList.contains('toogle-layout-border');
    columns.forEach((column) => {
      column.classList.toggle('toogle-layout-border', hide);
      column.classList.remove('doted-border'); // пунктир старых документов
    });
    this.refreshObject();
  }

  /**
   * Третья колонка при смене раскладки: остаётся, создаётся или убирается.
   * Содержимое убираемой колонки переезжает во вторую.
   */
  private updateThirdColumn(id: string, widthClass: string | null) {
    const second = this.findHTMLElementById('layout-col', `${id}-column-2`)!;
    const third = this.findHTMLElementById('layout-col', `${id}-column-3`);
    if (!widthClass) {
      const source = third?.querySelector('.html-editor--content');
      if (
        source?.textContent.trim() ||
        source?.querySelector('img, iframe, table, hr')
      ) {
        second
          .querySelector('.html-editor--content')
          .append(...Array.from(source.childNodes));
      }
      third?.remove();
      return null;
    }
    if (third) {
      third.removeAttribute('style');
      third.className = `layout-col ${widthClass} m-l-20`;
      return third;
    }
    second.insertAdjacentHTML(
      'afterend',
      `<div id="${id}-column-3" class="layout-col ${widthClass} m-l-20" contenteditable="false">
          <div contenteditable="true" class="html-editor--content">
            <div class="html-editor--inside-container"></div>
          </div>
        </div>`
    );
    return this.findHTMLElementById('layout-col', `${id}-column-3`);
  }

  checkClickOutsideElement(id: any) {
    let arr = this.clickOutsideList.filter((element) => {
      if (element.elementId == id) {
        return true;
      }
      return false;
    });
    if (!arr || !arr.length) {
      return false;
    } else {
      return true;
    }
  }

  readVideo() {
    this.moveCarret(this.nodeWithCarret);
    let self = this;
    let id = `f${(~~(Math.random() * 1e8)).toString(16)}`;
    let video = `
        <div id='${
          self.videoContainerId + id
        }' class="img-wrap df youtube-box img-container" contenteditable="false" style="height: fit-content;cursor: col-resize;width: fit-content; padding:2px 0">
        <iframe class="youtube-wrap" src="${
          self.selectedAssetsVideo
        }" frameborder="0" style="pointer-events: all" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowfullscreen></iframe>
        <div class="marker-b img-marker"></div>
        <div class="marker-b-r img-marker"></div>
        <div class="marker-r img-marker"></div>
        </div>
        <div class="html-editor--inside-container" contenteditable="true"></div>
        `;
    document.execCommand('insertHTML', false, video);

    this.wireMedia(self.videoContainerId + id);
    this.nodeWithCarret = null;
    this.showVideoDialog = false;
    this.showDialog = false;
  }

  writeValue(value: any) {
    this.content = cleanDocumentHtml(value ?? '');
    // NgModel delivers the initial value after ngAfterViewInit has already
    // built the editable DOM, so sync it here as well. Forms never echo
    // view-originated changes back into writeValue, so this cannot loop.
    if (this.viewReady) {
      this.renderDocument();
    }
  }

  propagateChange = (_: any) => {};

  registerOnChange(fn: any) {
    this.propagateChange = fn;
  }

  registerOnTouched() {}

  findHTMLElementById(className: any, id: any) {
    let element: any = null;
    if (this.editableContainer.nativeElement) {
      this.editableContainer.nativeElement
        .querySelectorAll('.' + className)
        .forEach((el: any) => {
          if ((el as HTMLElement).getAttribute('id') === id) {
            element = el;
          }
        });
    }
    return element;
  }

  findHRElementById(id: any) {
    let element: any = null;
    if (this.editableContainer.nativeElement) {
      this.editableContainer.nativeElement
        .querySelectorAll('hr')
        .forEach((el: any) => {
          if ((el as HTMLElement).getAttribute('id') === id) {
            element = el;
          }
        });
    }
    return element;
  }

  /** Разрывы действуют только в тексте: таблица, колонки и колонтитул не делятся. */
  canBreakPage = computed(
    () => this.panel() === 'text' && this.objectState()?.kind !== 'columns'
  );

  /** Ручной разрыв: всё, что после курсора, начинается с нового листа. */
  insertPageBreak() {
    const node = this.getSelectionStart() as Element | null;
    if (!node || !this.insideContainer()?.contains(node) || node.closest('table, .html-editor--row')) {
      return;
    }
    const inside = node.classList.contains(TEXT_CLASS) ? (node as HTMLElement) : this.textAround(node);
    const selection = window.getSelection()!;
    const range = selection.getRangeAt(0);
    let block = node === inside ? null : node;
    while (block && block.parentElement !== inside) {
      block = block.parentElement;
    }
    const rest = document.createRange();
    rest.setStart(range.endContainer, range.endOffset);
    rest.setEndAfter(block ?? inside.lastChild ?? inside);
    const isLast = !!block && !block.nextElementSibling;

    const isBreak = (el?: Element | null) => !!el?.classList.contains(PAGE_BREAK_CLASS);
    const before = document.createRange();
    before.setStart(block ?? inside, 0);
    before.setEnd(range.startContainer, range.startOffset);
    if (isBreak(block?.previousElementSibling) && !before.toString().trim()) {
      this.showNotice('This text already starts on a new page.');
      return;
    }
    if (isBreak(block?.nextElementSibling) && !rest.toString().trim() && block!.textContent!.trim()) {
      const following = block!.nextElementSibling!.nextElementSibling;
      if (following) {
        this.moveCarretToStart(following);
        requestAnimationFrame(() => this.revealCaret());
        return;
      }
    }

    let next: Element | null = null;
    const item = listItem(node as HTMLElement, inside);
    if (item) {
      // Команда браузера вставила бы линию внутрь пункта, где она не действует.
      rest.setEndAfter(item);
      const done = !!item.textContent!.trim() && !rest.toString().trim();
      next = done ? (item.nextElementSibling ?? block!.nextElementSibling) : item;
      if (!next) {
        next = document.createElement('p');
        next.append(document.createElement('br'));
        block!.after(next);
      }
      this.setPageBreak(next as HTMLElement, true);
    } else {
      // Пустая строка нужна, только если дальше писать негде.
      const empty = !block?.textContent!.trim() && !block?.querySelector('img, iframe');
      const id = `break-${newId()}`;
      const line = `<hr id="${id}" class="${PAGE_BREAK_CLASS}">`;
      document.execCommand(
        'insertHTML',
        false,
        empty || (isLast && !rest.toString().trim()) ? `${line}<p><br></p>` : line
      );
      const inserted = document.getElementById(id);
      if (!inserted) {
        return;
      }
      this.prepareLine(inserted);
      next = inserted.nextElementSibling;
    }
    if (next) {
      this.moveCarretToStart(next);
    }
    this.scheduleToolbarSync();
    requestAnimationFrame(() => this.revealCaret());
  }

  /**
   * Пустой остаток листа над разрывом принадлежит тексту перед ним. Браузер
   * ставит курсор в следующий абзац и прокручивает страницу на другой лист.
   */
  private caretAboveBreak(event: MouseEvent) {
    const inside = this.insideContainer();
    if (event.button || event.target !== inside) {
      return;
    }
    for (const next of this.pageStarts) {
      let previous = next?.previousElementSibling;
      while (previous?.classList.contains(PAGE_BREAK_CLASS)) {
        previous = previous.previousElementSibling;
      }
      if (
        previous?.matches('p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre') &&
        event.clientY > previous.getBoundingClientRect().bottom &&
        event.clientY < next!.getBoundingClientRect().top
      ) {
        event.preventDefault();
        inside!.focus({ preventScroll: true });
        this.moveCarret(previous);
        return;
      }
    }
  }

  /**
   * У ячейки есть поля вокруг области ввода. Нажатие в них выделяло таблицу, но
   * курсор оставался в прежнем абзаце, и панель показывала его настройки.
   */
  private caretIntoCell(event: MouseEvent) {
    const target = event.target as Element;
    const container = target.closest('.table-container');
    const field = target.closest('[contenteditable="true"]');
    if (event.button || !container || (field && container.contains(field))) {
      return;
    }
    event.preventDefault(); // ручки таблицы тоже не должны уводить курсор
    const cell = target.matches('td, th, .table-cell') && target.closest('td, th');
    const text = cell && cell.querySelector<HTMLElement>('.table-cell [contenteditable="true"]');
    if (text && !event.shiftKey) {
      text.focus({ preventScroll: true });
      this.moveCarret(text);
    }
  }

  private moveCarretToStart(element: Element) {
    window.getSelection()?.collapse(element, 0);
  }

  insertHorizontalRule() {
    const id = newId();
    document.execCommand('insertHorizontalRule', false, id);
    const line = this.findHRElementById(id);
    if (line) {
      this.prepareLine(line);
    }
  }

  /** Отступ под линией; у разрыва — ещё и начало новой страницы при печати. */
  private prepareLine(line: HTMLElement) {
    if (line.classList.contains('break-page-line')) {
      line.style.breakAfter = 'page';
    } else {
      line.style.paddingBottom = '1rem';
    }
  }

  setFontSize(size: any) {
    document.execCommand('FontSize', false, size);
    if (size === '8') {
      // Команда знает размеры только до 7; восьмой (48px) есть в наших стилях.
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      this.editableContainer.nativeElement
        .querySelectorAll('font[size="7"]')
        .forEach((font: Element) => {
          if (range?.intersectsNode(font)) {
            font.setAttribute('size', '8');
          }
        });
    }
    this.checkLiTag(this.editableContainer.nativeElement);
    this.scheduleToolbarSync();
  }

  exec(command: string, value: string = '') {
    document.execCommand(command, false, value);
    this.scheduleToolbarSync();
  }

  checkBlockCol(table: any, rowCount: any) {
    let self = this;
    self.minRowIndex = 0;
    self.maxRowIndex = rowCount - 1;
    self.minCellIndex = self.startSelectedCellIndex;
    self.maxCellIndex = self.startSelectedCellIndex;
    for (
      let indexRow = self.minRowIndex;
      indexRow <= self.maxRowIndex;
      indexRow++
    ) {
      for (
        let indexCell = self.minCellIndex;
        indexCell <= self.maxCellIndex;
        indexCell++
      ) {
        if ((table as any).rows[indexRow].cells[indexCell]) {
          let cssDisplayCol = window
            .getComputedStyle(
              (table as any).rows[indexRow].cells[indexCell],
              null
            )
            .getPropertyValue('display');
          let rowDysplaySpan = (table as any).rows[indexRow].cells[
            indexCell
          ].getAttribute('rowspan');
          let colDysplaySpan = (table as any).rows[indexRow].cells[
            indexCell
          ].getAttribute('colspan');
          if (cssDisplayCol == 'none' || rowDysplaySpan || colDysplaySpan) {
            self.blockAddCol = true;
          }
        }
      }
    }
  }

  checkBlockRow(table: any, colCount: any) {
    let self = this;
    self.minRowIndex = self.startSelectedRowIndex;
    self.maxRowIndex = self.startSelectedRowIndex;
    self.minCellIndex = 0;
    self.maxCellIndex = colCount - 1;

    for (
      let indexRow = self.minRowIndex;
      indexRow <= self.maxRowIndex;
      indexRow++
    ) {
      for (
        let indexCell = self.minCellIndex;
        indexCell <= self.maxCellIndex;
        indexCell++
      ) {
        if ((table as any).rows[indexRow]) {
          let cssDisplayRow = window
            .getComputedStyle(
              (table as any).rows[indexRow].cells[indexCell],
              null
            )
            .getPropertyValue('display');
          let rowDysplaySpan = (table as any).rows[indexRow].cells[
            indexCell
          ].getAttribute('rowspan');
          let colDysplaySpan = (table as any).rows[indexRow].cells[
            indexCell
          ].getAttribute('colspan');
          if (cssDisplayRow == 'none' || rowDysplaySpan || colDysplaySpan) {
            self.blockAddRow = true;
          }
        }
      }
    }
  }

  checkLiTag(elementTag: any) {
    setTimeout(() => {
      let lis = elementTag.getElementsByTagName('li');
      for (let index = 0; index < lis.length; index++) {
        const el = lis[index];
        let fontEl = el.getElementsByTagName('font');
        if (fontEl.length) {
          let fontSize = fontEl[0].getAttribute('size');
          switch (fontSize) {
            case '1':
              el.style.fontSize = '10px';
              break;
            case '2':
              el.style.fontSize = '12px';
              break;
            case '3':
              el.style.fontSize = '14px';
              break;
            case '4':
              el.style.fontSize = '16px';
              break;
            case '5':
              el.style.fontSize = '18px';
              break;
            case '6':
              el.style.fontSize = '24px';
              break;
            case '7':
              el.style.fontSize = '32px';
              break;
            case '8':
              el.style.fontSize = '48px';
              break;
            default:
              break;
          }
        }
      }
    }, 0);
  }

  insertList(type: any) {
    switch (type) {
      case 'num':
        this.currentUnorderedList.set(false);
        document.execCommand('insertOrderedList', false, null as any);
        break;
      case 'dot':
        this.currentOrderedList.set(false);
        document.execCommand('insertUnorderedList', false, null as any);
        break;
      default:
        break;
    }
    // Снятый список оставляет текст без абзаца.
    this.wrapTypedText();
    this.checkLiTag(this.editableContainer.nativeElement);
    this.scheduleToolbarSync();
  }

  /**
   * Элемент с текстом у курсора. После загрузки курсор стоит на границе всего
   * документа, и оформление нужно брать у соседнего блока, а не у контейнера.
   */
  private caretElement(start: Element): Element {
    const { anchorNode, anchorOffset } = document.getSelection()!;
    if (anchorNode !== start) {
      return start;
    }
    // Переносы строк между блоками курсором не считаются.
    const isBlank = (child: Node) => child.nodeType === Node.TEXT_NODE && !child.textContent!.trim();
    const children = Array.from(start.childNodes);
    let node: Node | undefined =
      children.slice(anchorOffset).find((child) => !isBlank(child)) ??
      children.reverse().find((child) => !isBlank(child));
    while (node instanceof Element && node.firstChild) {
      node = node.firstChild;
    }
    return node?.parentElement ?? start;
  }

  getSelectionStart() {
    var node = document.getSelection()!.anchorNode;
    if (node) {
      return node.nodeType == 3 ? node.parentNode : node;
    } else {
      return null;
    }
  }

  addedVideoByUrl(e: any) {
    let videoId;
    let param;
    let id;
    let url;
    let urlArr = e.split('watch?v=');
    if (urlArr.length > 1) {
      videoId = urlArr[urlArr.length - 1];
      param = videoId.split('&');
      if (param.length > 1) {
        id = param[0];
      } else {
        id = videoId;
      }
      url = `https://youtube.com/embed/${id}`;
    } else {
      urlArr = e.split('/');
      urlArr[urlArr.length - 2] = 'youtube.com/embed';
      url = urlArr.join('/');
    }
    this.selectedAssetsVideo = url;
    setTimeout(() => {
      let element = document.getElementById('myFrame') as HTMLIFrameElement;
      if (element) {
        element.src = this.selectedAssetsVideo;
      }
    }, 200);
  }

  resizableGrid(table: any, keepWidths = false) {
    const self = this;
    let row = table.getElementsByTagName('tr')[0],
      cols = row ? row.children : undefined;
    if (!cols) return;
    let tableHeight = table.offsetHeight;
    let tableWidth = table.offsetWidth;

    for (var i = 0; i < cols.length - 1; i++) {
      let col = cols[i];
      if (!keepWidths || !col.style.width) {
        // Ширина экрана телефона не должна стать шириной столбца на листе.
        col.style.width = self.compact() ? 100 / cols.length + '%' : tableWidth / cols.length + 'px';
      }
      createResizebleDivs(col, tableHeight);
    }

    function createResizebleDivs(col: any, tableHeight: any) {
      let divList = col.querySelectorAll('.resize-element');
      if (divList?.length) {
        divList.forEach((element: any) => {
          element.remove();
        });
      }

      var div = createDiv(tableHeight);
      col.appendChild(div);
      col.style.position = 'relative';
      setListeners(div);
    }
    function setListeners(grip: HTMLElement) {
      grip.addEventListener('mousedown', (down: MouseEvent) => {
        const drag = startColumnDrag(grip.parentElement as HTMLTableCellElement, self.compact());
        if (!drag || down.button) {
          return;
        }
        down.preventDefault(); // курсор и выделение остаются в тексте
        const move = (event: MouseEvent) => drag.move(event.pageX - down.pageX);
        const stop = () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', stop);
          document.documentElement.classList.remove('html-editor--column-drag');
        };
        // Высота строк меняется, и ручки строятся заново, поэтому слушает документ.
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', stop);
        document.documentElement.classList.add('html-editor--column-drag');
      });
    }

    function createDiv(height: any) {
      var div = document.createElement('div');
      div.style.top = '-1px';
      div.style.right = '-1px';
      div.style.width = '5px';
      div.style.position = 'absolute';
      div.style.cursor = 'col-resize';
      div.style.userSelect = 'none';
      div.style.zIndex = '10';
      div.style.height = height + 'px';
      div.classList.add('resize-element');
      return div;
    }

    function outputsize() {
      let height = table.offsetHeight;
      let row = table.getElementsByTagName('tr')[0],
        cols = row ? row.children : undefined;
      if (!cols) return;

      for (var i = 0; i < cols.length - 1; i++) {
        let col = cols[i];
        createResizebleDivs(col, height);
      }
    }

    // В следующем кадре: новые ручки вызывают пересчёт страниц, а менять размеры
    // внутри самого ResizeObserver нельзя — браузер сообщает о зацикливании.
    this.tableObservers.get(table)?.disconnect();
    const observer = new ResizeObserver(() => requestAnimationFrame(outputsize));
    observer.observe(table);
    this.tableObservers.set(table, observer);
  }

  setInteract(id: any, column: any, col1: any, col2: any, col3: any, value: any) {
    let obj = {};
    let marker_l = `<div class="marker-l row-marker"></div>`;
    let marker_r = `<div class="marker-r row-marker"></div>`;
    switch (column) {
      case 'column-1':
        obj = {
          left: false,
          right: true,
          bottom: false,
          top: false,
        };
        break;
      case 'column-2':
        if (value === '1:1:1' || value === '1:2:1') {
          let col_2 = document.getElementById(id + '-column-2');
          let r_marker = col_2!.querySelector('.marker-r');
          if (!r_marker) {
            // Не через innerHTML: иначе таблицы и чипы потеряют обработчики.
            col_2!.insertAdjacentHTML('beforeend', marker_r);
          }
          obj = {
            left: true,
            right: true,
            bottom: false,
            top: false,
          };
        } else {
          let col_2 = document.getElementById(id + '-column-2');
          let r_marker = col_2!.querySelector('.marker-r');
          if (r_marker) {
            r_marker.remove();
          }
          obj = {
            left: true,
            right: false,
            bottom: false,
            top: false,
          };
        }
        break;
      case 'column-3':
        let col_3 = document.getElementById(id + '-column-3');
        if (col_3) {
          let checkMarker = col_3.querySelector('.marker-l');
          if (!checkMarker) {
            col_3.insertAdjacentHTML('beforeend', marker_l);
          }
        }
        obj = {
          left: true,
          right: false,
          bottom: false,
          top: false,
        };
        break;

      default:
        break;
    }

    interact(`#${id}-${column}`).resizable({
      edges: obj,

      listeners: {
        move(event) {
          var target = event.target;
          if (event.rect.width > 100) {
            let targetBound = target.getBoundingClientRect();
            let w = event.rect.width - parseFloat(targetBound.width);
            if (column === 'column-1') {
              interactCol(col2, target, event, w);
            } else if (column === 'column-2') {
              col3 = document.getElementById(id + '-column-3');
              if (!col3) {
                interactCol(col1, target, event, w);
              } else {
                if (event.deltaRect.left) {
                  interactCol(col1, target, event, w);
                } else if (event.deltaRect.right) {
                  interactCol(col3, target, event, w);
                }
              }
            } else if (column === 'column-3') {
              interactCol(col2, target, event, w);
            }
          }
        },
      },
      modifiers: [
        interact.modifiers.restrictSize({
          min: { width: 20, height: 20 },
        }),
      ],

      inertia: true,
    });

    function interactCol(col: any, target: any, event: any, w: any) {
      let bRect = col.getBoundingClientRect();
      if (bRect.width - w >= 100) {
        col.style.maxWidth = bRect.width - w + 'px';
        target.style.maxWidth = event.rect.width + 'px';
        col.style.width = bRect.width - w + 'px';
        target.style.width = event.rect.width + 'px';
      }
    }
  }

  setResize(id: any) {
    let obj;
    let header: any;
    let footer: any;
    switch (id) {
      case 'html-editor--header-block':
        obj = {
          right: false,
          top: false,
          left: false,
          bottom: true,
        };
        header = document.getElementById(id);
        id = '#' + id;
        break;
      case 'html-editor--footer-block':
        obj = {
          right: false,
          top: true,
          left: false,
          bottom: false,
        };
        footer = document.getElementById(id);
        id = '#' + id;
        break;

      default:
        obj = {
          right: true,
          top: false,
          left: false,
          bottom: true,
        };
        break;
    }
    let self = this;
    function outputsize() {
      self.schedulePageBoundaries();
    }
    let resizeHeader = new ResizeObserver(outputsize);
    let resizeFooter = new ResizeObserver(outputsize);
    if (header) {
      resizeHeader.unobserve(header);
      resizeHeader.observe(header);
    }
    if (footer) {
      resizeFooter.unobserve(footer);
      resizeFooter.observe(footer);
    }

    interact(id).resizable({
      edges: obj,

      listeners: {
        move(event) {
          var target = event.target;
          var x = parseFloat(target.getAttribute('data-x')) || 0;
          var y = parseFloat(target.getAttribute('data-y')) || 0;
          let targetId = event.target.getAttribute('id');

          let child = document.getElementById(targetId + '-column-1');
          let childHeight;
          if (child) {
            childHeight = (child as HTMLElement).getBoundingClientRect().height;
          }
          if (
            targetId === 'html-editor--header-block' ||
            targetId === 'html-editor--footer-block'
          ) {
            let padding = targetId === 'html-editor--header-block' ? 40 : 20;
            if (event.rect.height > childHeight! + padding) {
              // Ширину не трогаем: ресайз колонтитулов только вертикальный, а
              // запись измеренной внешней ширины в style.width при content-box
              // и full-bleed маргинах раздувала блок на 42px за каждый drag.
              target.style.minHeight = event.rect.height + 'px';
            }
          } else {
            target.style.width = event.rect.width + 'px';
            target.style.height = event.rect.height + 'px';
          }
        },
      },
      modifiers: [
        interact.modifiers.restrictSize({
          min: { width: 20, height: 20 },
        }),
      ],

      inertia: true,
    });
  }

  addTymeDateChipsInHeaderFooter(type: any, btnType: any) {
    let self = this;
    const master = document.getElementById(`html-editor--${btnType}-block`);
    const instanceOf = (node: any): HTMLElement | null =>
      node?.closest?.(
        `#html-editor--${btnType}-block, [data-hf-clone="${btnType}"]`
      ) ?? null;
    // Курсор вне колонтитула: чип ставится в конец его текста.
    if (!instanceOf(self.getSelectionStart())) {
      const region = master?.querySelector('.html-editor--content');
      if (!region) {
        return;
      }
      self.moveCarret(region, true);
    }
    self.settleFieldCaret();
    self.nodeWithCarret = self.getSelectionStart();
    const instance = instanceOf(self.nodeWithCarret);
    let checkContentEditable;
    let checlAttrParent;
    if (self.nodeWithCarret) {
      checkContentEditable =
        self.nodeWithCarret.getAttribute('contenteditable');
      checlAttrParent = self.nodeWithCarret.getAttribute('parent');
    }

    if (
      !checlAttrParent &&
      checkContentEditable !== 'false' &&
      self.nodeWithCarret &&
      !self.nodeWithCarret.className.includes(`${btnType}-marker`) &&
      !self.nodeWithCarret.className.includes(`pi`) &&
      !self.nodeWithCarret.className.includes(`marker-l`) &&
      !self.nodeWithCarret.className.includes(`html-editor--chips`) &&
      !self.nodeWithCarret.className.includes(`marker-r`)
    ) {
      let obj = {
        name: type === 'time' ? 'Time' : 'Date',
        apiKey: type === 'time' ? 'header_dateTime' : 'header_date',
        apiName: type === 'time' ? 'header_dateTime' : 'header_date',
        key: type === 'time' ? 'header_dateTime' : 'header_date',
        type: type === 'time' ? 'header_dateTime' : 'header_date',
      };
      let id = `html-editor--${btnType}-${type}-chip`;
      self.pasteHtmlDateTimeAtCaret(obj, id);
      if (instance && instance !== master) {
        // Меню открыто на копии: переносим чип в мастер, остальные копии
        // пересоберёт пересчёт страниц.
        instance
          .querySelectorAll('.html-editor--content [id]')
          .forEach((el) => el.removeAttribute('id'));
        self.syncHeaderFooterInstances(instance);
        self.headerFooterDirty = true;
        self.schedulePageBoundaries();
      }
    }
    self.nodeWithCarret = null;
  }

  /** Элемент с курсором; если курсор вне документа — его последний блок. */
  private caretBlock(): Element | null {
    const node = this.getSelectionStart() as Element | null;
    const inside = this.insideContainer();
    return node && node !== inside && this.editableContainer.nativeElement.contains(node)
      ? node
      : inside?.lastElementChild ?? inside;
  }

  openDialog(): void {
    this.nodeWithCarret = this.caretBlock();
    this.selectedAssetsImg = '';
    this.selectedAssetsVideo = '';
    const dialogRef = this.dialog.open(HtmlEditorDialogComponent, {});

    dialogRef.componentInstance.buttonClick.subscribe((data) => {
      if (!data) {
        return;
      }
      if (!this.showVideoDialog) {
        this.selectedAssetsImg = data;
        this.readImg();
      } else {
        this.selectedAssetsVideo = data;
        this.readVideo();
      }
    });
    this.showVideoDialog = false;
  }

  onDrop(event: any) {
    let self = this;
    event.preventDefault();
    if (self.selectedItem) {
      event.dataTransfer.effectAllowed = 'none';
      self.dropItem(event);
      self.selectedItem = null;
    }
  }

  allowDrop(event: any) {
    event.preventDefault();
  }

  /**
   * Единственный путь подготовки контента, покидающего редактор
   * (превью и экспорт): документ без интерфейса редактора → резолв чипов.
   */
  private prepareExportHtml(): string {
    const { header, body, footer } = splitDocument(
      serializeDocument(this.editableContainer.nativeElement)
    );
    let dummyDiv = document.createElement('div');
    dummyDiv.innerHTML = `${header}<div class="html-editor--inside-container">${body}</div>${footer}`;
    let headerChips = dummyDiv.querySelectorAll('[header-var]');
    let templateChips = dummyDiv.querySelectorAll('[template-var]');
    if (headerChips?.length) this.setInfoInChips(headerChips, 'header-var');
    if (templateChips?.length) this.setInfoInChips(templateChips, 'template-var');
    return dummyDiv.innerHTML;
  }

  showPreview() {
    this.previewZoom.set(1); // раскладка меряется без масштаба
    this.previewState.set(true);
    this.previewContent = this.prepareExportHtml();
  }

  closePreview() {
    this.previewState.set(false);
  }

  /**
   * Скачивает документ файлом. Его строит скрытое превью: для PDF — по листам,
   * для Word — целиком, на страницы его делит сам Word.
   */
  exportFile({ kind, name }: ExportRequest) {
    if (this.exporting()) {
      return;
    }
    this.showExport.set(false);
    this.exportName = name;
    this.showNotice('');
    this.previewContent = this.prepareExportHtml();
    this.exporting.set(kind);
  }

  async onExportReady(stage: HTMLElement, kind: ExportKind) {
    const title = kind === 'pdf' ? 'PDF' : 'Word file';
    try {
      const pages = Array.from(stage.querySelectorAll<HTMLElement>('.preview-page'));
      const { blob, skippedImages } =
        kind === 'pdf' ? await this.createPdf(pages) : await this.createDocx(pages[0]);
      this.saveFile(blob, safeFilename(this.exportName, kind));
      if (skippedImages) {
        const images = skippedImages === 1 ? '1 image' : `${skippedImages} images`;
        this.showNotice(`${title} saved without ${images} that could not be loaded from the source site.`);
      }
    } catch (error) {
      console.error(error);
      this.showNotice(`Could not create the ${title}. Check your connection and try again.`);
    } finally {
      this.exporting.set(null);
    }
  }

  private showNotice(text: string) {
    clearTimeout(this.noticeTimer);
    this.notice.set(text);
    if (text) {
      this.noticeTimer = setTimeout(() => this.notice.set(''), 8000);
    }
  }

  /** Print: открыть превью и напечатать его, когда страницы построятся. */
  printDocument() {
    this.showExport.set(false);
    this.showPreview();
    this.pendingPrint = true;
  }

  /** Вызывается из шаблона по (rendered) превью. */
  onPreviewRendered() {
    this.fitPreview();
    if (!this.pendingPrint) return;
    this.pendingPrint = false;
    // Размер бумаги для печати — тот же, что у листов превью.
    const style = document.createElement('style');
    style.setAttribute('data-print-page-size', '');
    style.textContent =
      `@page { size: ${this.selectedPaperFormat().name} ${this.cropFormat()}; margin: 0; }`;
    document.head.appendChild(style);
    window.addEventListener(
      'afterprint',
      () => {
        // Срабатывает и на «Сохранить», и на «Отмена» диалога печати.
        style.remove();
        this.closePreview();
      },
      { once: true }
    );
    window.print();
  }

  setInfoInChips(arr: any, attr: any) {
    for (let index = 0; index < arr.length; index++) {
      const element = arr[index];
      let type = element.getAttribute(attr);
      let style = element.getAttribute('style');
      style = style ? style : '';
      let innerText = '';
      switch (type) {
        case 'header_dateTime':
          innerText = this.formatTime();
          break;
        case 'header_date':
          innerText = this.formatDate();
          break;
        case 'f__reference':
          innerText = '<a href="https://example.com">https://example.com</a>';

          break;
        case 'f__location':
          innerText = '12 Linden Street, Greenfield';

          break;
        case 'f__number':
          innerText = '237';

          break;
        case 'f__text':
          innerText = 'Some Text';

          break;
        case 'f__user':
          innerText = 'Administrator';

          break;
        case 'f__email':
          innerText = 'anna@example.com';

          break;
        case 'f__time':
          innerText = this.formatDate() + ' ' + this.formatTime();

          break;
        case 'f__company':
          innerText = 'Linden Studio';

          break;
        case 'f__page':
          innerText = '<span data-page-number>1</span>';
          break;

        default:
          break;
      }
      let child = element.querySelector('.html-editor--chips');
      if (child) {
        child.innerHTML = innerText;
        let childStyle = child.getAttribute('style');
        childStyle = childStyle ? childStyle : '';
        if (childStyle || style) {
          let newStyle = childStyle + ' ' + style;
          child.setAttribute('style', newStyle);
        }
        element.outerHTML = child.outerHTML;
      }
    }
  }

  // ===== Панель настроек =====

  /** Панель следует за курсором: таблица, колонтитул или абзац. */
  private followCaret(node: Element) {
    if (!this.object || holdsCaret(this.object.kind)) {
      const holder = node.closest('.table-container, .html-editor--row');
      this.selectObject(holder && findObject(holder));
    }
    const cell = node.closest<HTMLTableCellElement>('.table-container td');
    const tools = cell && this.tables.get(cell.closest('table')!.id);
    if (cell && tools) {
      if (this.activeTable !== tools || this.panel() !== 'table' || !cell.classList.contains('active')) {
        tools.select(cell);
      }
      return;
    }
    const block = node.closest(
      `#${HEADER_BLOCK_ID}, #${FOOTER_BLOCK_ID}, [data-hf-clone]`
    );
    if (block) {
      this.selectHeaderFooter(block.getAttribute('type') as 'header' | 'footer');
      return;
    }
    this.selectHeaderFooter(null);
  }

  private refreshPanel() {
    const context = this.panel();
    if (context === 'table') {
      this.tableState.set(this.readTable());
    } else if (context === 'text') {
      this.paragraph.set(this.readParagraph());
    } else {
      this.headerFooter.set(this.readHeaderFooter(context));
    }
  }

  private readParagraph(): ParagraphState | null {
    const inside = this.insideContainer();
    const blocks = inside ? selectedBlocks(inside) : [];
    const block = blocks[0];
    if (!inside || !block) {
      return null;
    }
    const format = this.paragraphFormatList.find((item) => item.tag === block.localName);
    return {
      name: block.localName === 'li' ? 'List item' : block.localName === 'p' ? 'Paragraph' : format!.lable,
      count: blocks.length,
      lineHeight: block.style.lineHeight,
      spaceAfter: block.style.marginBottom,
      startsPage: breaksBefore(block, this.textAround(block)),
      canStartPage: blocks.length === 1 && !block.closest('table, .html-editor--row'),
    };
  }

  formatParagraph(property: BlockProperty, value: string) {
    const inside = this.insideContainer();
    if (inside) {
      formatBlocks(selectedBlocks(inside), property, value);
      this.refreshPanel();
    }
  }

  startOnNewPage(on: boolean) {
    const inside = this.insideContainer();
    const block = inside && selectedBlocks(inside)[0];
    if (block) {
      this.setPageBreak(block, on);
      this.refreshPanel();
    }
  }

  private setPageBreak(block: HTMLElement, on: boolean) {
    const line = setBreakBefore(block, this.textAround(block), on);
    if (line) {
      this.prepareLine(line);
    }
  }

  private readTable(): TableState | null {
    const tools = this.activeTable;
    if (!tools) {
      return null;
    }
    const { table } = tools;
    const range = tools.range();
    const cell = table.rows[range.minRow]?.cells[range.minCol];
    return {
      columns: table.rows[0].cells.length,
      rows: table.rows.length,
      headerRow: table.classList.contains('header-row'),
      headerColumn: table.classList.contains('header-column'),
      style: tableStyle(table),
      canMerge: range.minRow !== range.maxRow || range.minCol !== range.maxCol,
      canSplit: hasMergedCells(table, range),
      fill: toHex(cell?.style.background ?? ''),
      hiddenBorders: hiddenBorders(table, range),
    };
  }

  runTableAction(action: TableAction) {
    const tools = this.activeTable;
    if (!tools) {
      return;
    }
    switch (action) {
      case 'row-above':
      case 'row-below':
        tools.addRow(action === 'row-below');
        break;
      case 'column-left':
      case 'column-right':
        tools.addColumn(action === 'column-right');
        break;
      case 'equal-columns':
        equalizeColumns(tools.table);
        break;
      case 'header-row':
      case 'header-column':
        tools.table.classList.toggle(action);
        break;
      case 'merge':
        tools.merge();
        break;
      case 'split':
        tools.split();
        break;
      case 'delete':
        tools.remove();
        this.leaveTable(tools);
        break;
    }
    this.refreshPanel();
  }

  setActiveTableStyle(style: TableStyle) {
    if (this.activeTable) {
      setTableStyle(this.activeTable.table, style);
      this.refreshPanel();
    }
  }

  fillSelectedCells(color: string) {
    if (this.activeTable) {
      fillCells(this.activeTable.table, this.activeTable.range(), color);
      this.refreshPanel();
    }
  }

  toggleSelectedBorder(side: BorderSide) {
    if (this.activeTable) {
      toggleBorder(this.activeTable.table, this.activeTable.range(), side);
      this.refreshPanel();
    }
  }

  private leaveTable(tools: TableTools) {
    if (this.activeTable !== tools) {
      return;
    }
    this.activeTable = null;
    this.selectedTable = null;
    this.selectedTableId = null;
    if (this.object?.element.contains(tools.table)) {
      this.selectObject(null);
    }
    if (this.panel() === 'table') {
      this.panel.set('text');
      this.refreshPanel();
    }
  }

  // ===== Полоса выбранного элемента =====

  private selectObject(object: DocumentObject | null) {
    const previous = this.object;
    if (previous?.element !== object?.element) {
      previous?.element.classList.remove('html-editor--selected', 'to_remove');
      // У таблицы выделены ячейки, рамка вокруг неё была бы лишней.
      if (object && object.kind !== 'table') {
        object.element.classList.add('html-editor--selected');
      }
      this.mastersObserver?.takeRecords();
    }
    this.object = object;
    this.refreshObject();
  }

  private refreshObject() {
    this.objectState.set(this.object && readObject(this.object));
  }

  private unselect(root: Element) {
    root
      .querySelectorAll('.html-editor--selected')
      .forEach((el) => el.classList.remove('html-editor--selected'));
  }

  styleSelected({ name, value }: { name: StyleName; value: string }) {
    if (this.object) {
      styleObject(this.object, name, value);
      this.syncCopy(this.object.element);
      this.refreshObject();
    }
  }

  removeSelected() {
    const object = this.object;
    if (!object) {
      return;
    }
    if (object.kind === 'table') {
      this.runTableAction('delete');
      return;
    }
    const copy = object.element.closest<HTMLElement>('[data-hf-clone]');
    this.selectObject(null);
    object.element.remove();
    if (copy) {
      this.syncHeaderFooterInstances(copy);
    }
    this.refreshPanel();
  }

  /** Показывает красным то, что удалит кнопка. */
  hintRemoval(on: boolean) {
    this.object?.element.classList.toggle('to_remove', on);
    this.mastersObserver?.takeRecords();
  }

  /** Поле изменили в копии колонтитула — то же нужно мастеру и остальным копиям. */
  private syncCopy(element: HTMLElement) {
    const copy = element.closest<HTMLElement>('[data-hf-clone]');
    if (copy) {
      this.syncHeaderFooterInstances(copy);
    }
  }

  /** Полоса стоит под элементом, а у длинной таблицы — у нижнего края экрана. */
  placeObjectBar() {
    const bar = this.root.querySelector<HTMLElement>('.html-editor--object-bar');
    if (!this.object || !bar) {
      return;
    }
    if (!this.object.element.isConnected) {
      this.selectObject(null);
      return;
    }
    const area = bar.parentElement!.getBoundingClientRect();
    const box = this.object.element.getBoundingClientRect();
    const lowest = window.innerHeight - bar.offsetHeight - (this.compact() ? 72 : 12);
    const top = Math.max(box.top, Math.min(box.bottom + 8, lowest));
    const left = box.left + Math.max(0, (box.width - bar.offsetWidth) / 2);
    bar.style.top = `${top - area.top}px`;
    bar.style.left = `${Math.max(0, Math.min(left - area.left, area.width - bar.offsetWidth))}px`;
  }

  onScroll() {
    this.trackPage();
    this.placeObjectBar();
  }

  // ===== Панель и экран =====

  hidePanel(inTray: boolean) {
    this.panelInTray.set(inTray);
    this.panelOpen.set(false);
  }

  /** «Table settings»: развернуть панель и показать, где она. */
  revealPanel() {
    this.panelOpen.set(true);
    const panel = this.root.querySelector<HTMLElement>('.html-editor--panel');
    panel?.classList.remove('html-editor--panel-found');
    requestAnimationFrame(() => panel?.classList.add('html-editor--panel-found'));
  }

  trayTitle = computed(() => {
    const names = { text: 'Document', table: 'Table', header: 'Header', footer: 'Footer' };
    return `${names[this.panel()]} settings`;
  });

  dockPanel() {
    this.panelFloating.set(false);
    const panel = this.root.querySelector<HTMLElement>('app-settings-panel');
    if (panel) {
      resetWindow(panel);
    }
  }

  setParagraphFormat(tag: string) {
    this.selectedParagraphFormat.set(this.paragraphFormatList.find((format) => format.tag === tag));
    this.exec('removeFormat');
    this.exec('formatBlock', tag);
  }

  setFontFamily(value: string) {
    this.selectedFontFamily.set(this.fontFamilyList.find((font) => font.value === value));
    this.exec('fontName', value);
  }

  /** Пустой цвет — обычный цвет текста документа. */
  setTextColor(color: string) {
    this.exec('foreColor', color || toHex(getComputedStyle(this.editableContainer.nativeElement).color));
  }

  setHighlight(color: string) {
    this.exec('backColor', color || 'transparent');
  }

  /** Выделяет колонтитул на всех листах; null снимает выделение. */
  private selectHeaderFooter(type: 'header' | 'footer' | null) {
    this.panel.set(type ?? 'text');
    this.editableContainer.nativeElement
      .querySelectorAll(`#${HEADER_BLOCK_ID}, #${FOOTER_BLOCK_ID}, [data-hf-clone]`)
      .forEach((el: Element) =>
        el.classList.toggle('html-editor--selected', el.getAttribute('type') === type)
      );
    // Рамка выделения — служебная мутация, не правка мастера.
    this.mastersObserver?.takeRecords();
    this.refreshPanel();
  }

  private syncHeaderFooterFlags() {
    this.hasHeader.set(!!document.getElementById(HEADER_BLOCK_ID));
    this.hasFooter.set(!!document.getElementById(FOOTER_BLOCK_ID));
  }

  /** Номер страницы нужен только в колонтитулах. */
  panelFields = computed(() =>
    this.panel() === 'header' || this.panel() === 'footer'
      ? this.fieldsList
      : this.fieldsList.filter((field) => field.key !== 'f__page')
  );

  /** Ставит курсор в колонтитул: панель следует за ним и показывает его настройки. */
  editHeaderFooter(type: 'header' | 'footer') {
    const content = document.querySelector<HTMLElement>(`#html-editor--${type}-block .html-editor--content`);
    if (!content) {
      return;
    }
    content.focus({ preventScroll: true });
    this.moveCarret(content, true);
    content.scrollIntoView?.({ block: 'nearest' });
    this.scheduleToolbarSync();
  }

  toggleHeaderFooter({ type, on }: { type: 'header' | 'footer'; on: boolean }) {
    if (on) {
      this.generateHeaderFooter(type);
    } else {
      this.removeHeaderFooter(type);
    }
  }

  removeHeaderFooter(type: PanelContext) {
    document.getElementById(`html-editor--${type}-block`)?.remove();
    this.syncHeaderFooterFlags();
    this.selectHeaderFooter(null);
    this.headerFooterDirty = true;
    this.schedulePageBoundaries();
  }

  private readHeaderFooter(type: 'header' | 'footer'): HeaderFooterState | null {
    const block = document.getElementById(`html-editor--${type}-block`);
    return (
      block && {
        page: !!block.querySelector('.pageNumber-wrap'),
        date: !!block.querySelector('[header-var="header_date"]'),
        time: !!block.querySelector('[header-var="header_dateTime"]'),
        line: !block.classList.contains('toogle-layout-border'),
        background: toHex(block.style.background),
      }
    );
  }

  toggleHeaderFooterPart(part: HeaderFooterPart) {
    const type = this.panel();
    const block = document.getElementById(`html-editor--${type}-block`);
    if (!block) {
      return;
    }
    if (part === 'line') {
      block.classList.toggle('toogle-layout-border');
      block.classList.remove(`doted-border-${type}`); // пунктир старых документов
    } else {
      const existing = block.querySelector(
        part === 'page'
          ? '.pageNumber-wrap'
          : `[header-var="${part === 'date' ? 'header_date' : 'header_dateTime'}"]`
      );
      if (existing) {
        existing.remove();
      } else if (part === 'page') {
        block.insertAdjacentHTML(
          'beforeend',
          '<div class="pageNumber-wrap"><span class="pageNumber">1</span>/<span class="totalPages">-</span></div>'
        );
      } else {
        this.addTymeDateChipsInHeaderFooter(part, type);
      }
    }
    this.headerFooterDirty = true;
    this.schedulePageBoundaries();
    this.refreshPanel();
  }

  setHeaderFooterBackground(color: string) {
    document
      .getElementById(`html-editor--${this.panel()}-block`)
      ?.style.setProperty('background', color);
    this.refreshPanel();
  }

  /** Поле у курсора, а без курсора — в конце документа. */
  insertField(field: EditorField) {
    const host: HTMLElement = this.editableContainer.nativeElement;
    if (!host.contains(this.getSelectionStart() as Node | null) || !this.settleFieldCaret()) {
      const inside = this.insideContainer();
      this.moveCarret(inside?.lastElementChild ?? inside, true);
    }
    const instance = (this.getSelectionStart() as Element | null)?.closest<HTMLElement>(
      '[data-hf-clone]'
    );
    const id = `${(~~(Math.random() * 1e8)).toString(16)}`;
    this.pasteHtmlAtCaret(field, id);
    if (instance) {
      // Вставка на копии колонтитула: настоящий чип нужен мастеру.
      instance
        .querySelectorAll('.html-editor--content [id]')
        .forEach((el) => el.removeAttribute('id'));
      this.syncHeaderFooterInstances(instance);
      this.headerFooterDirty = true;
      this.schedulePageBoundaries();
    }
    this.scheduleToolbarSync();
  }

  /** Поле тащат из панели (null — отпустили). Место для него подсвечивают стили. */
  dragField(field: EditorField | null) {
    this.selectedItem = field;
    this.editableContainer.nativeElement.classList.toggle('html-editor--field-drag', !!field);
  }

  setPaperName(name: string) {
    this.selectedPaperFormat.set(
      this.paperFormatList.find((format) => format.name === name) ?? this.paperFormatList[0]
    );
  }

  /** Текущее выравнивание: и подпись, и значок кнопки на телефоне. */
  alignment = computed(() =>
    this.currentJustifyCenter() ? 'center' : this.currentJustifyRight() ? 'right' : 'left'
  );

  nextAlignment() {
    const next = { left: 'justifyCenter', center: 'justifyRight', right: 'justifyLeft' };
    this.exec(next[this.alignment()]);
  }

  hideKeyboard() {
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Нажатие кнопки тулбара не должно уводить курсор из документа. */
  keepCaret(event: Event) {
    if (!(event.target as Element).closest('input, select, app-export-panel')) {
      event.preventDefault();
    }
  }

  /** Вставка с телефона: таблица без выбора размера. */
  insertSmallTable() {
    this.generateTable({
      stopPropagation: () => {},
      srcElement: { id: 'table-3-3' },
    });
  }

  toggleExport() {
    if (this.showExport()) {
      this.closeExport();
    } else {
      this.showExport.set(true);
    }
  }

  closeExport() {
    if (this.showExport()) {
      this.showExport.set(false);
      this.exportButton.nativeElement.focus();
    }
  }

  // ===== Страницы =====

  /** Телефон: листов нет, остаются только ручные разрывы. */
  private showWithoutPages(host: HTMLElement) {
    this.pageLayout.clear();
    host.querySelector(':scope > .html-editor--page-layer')?.remove();
    host.style.minHeight = '';
    this.placeObjectBar();
    this.pageStarts = [];
    this.pageSketches.set([]);
    this.mastersObserver?.takeRecords();
  }

  /** Подпись стыка; у ручного разрыва — ещё и кнопка, которая его убирает. */
  private labelJoint(boundary: HTMLElement, index: number, table: boolean) {
    const gap = boundary.querySelector<HTMLElement>('.html-editor--page-gap');
    const label = gap?.querySelector('span');
    const button = gap?.querySelector('button');
    if (!label || !button) {
      return;
    }
    const block = this.pageStarts[index];
    const manual = !!block && breaksBefore(block, this.textAround(block));
    const page = index + 2;
    const text = manual
      ? `Page ${page} starts here`
      : `${table ? 'Table' : 'Text'} continues on page ${page}`;
    if (label.textContent !== text) {
      label.textContent = text;
    }
    button.hidden = !manual;
  }

  private removeBreakAt(button: HTMLElement) {
    const boundary = button.closest(`.${PAGE_BOUNDARY_CLASS}`)!;
    const index = Array.from(boundary.parentElement!.children).indexOf(boundary);
    const block = this.pageStarts[index];
    if (block?.isConnected) {
      this.setPageBreak(block, false);
    }
  }

  private scheduleSketch(inside: HTMLElement, geometry: Omit<SketchGeometry, 'width'>) {
    clearTimeout(this.sketchTimer);
    this.sketchTimer = setTimeout(() => {
      this.pageSketches.set(
        sketchPages(measureSketch(inside), { ...geometry, width: inside.offsetWidth || 1 })
      );
      this.trackPage();
    }, 250);
  }

  trackPage() {
    const pages = this.pageSketches().length;
    if (!pages || this.previewState()) {
      return;
    }
    const top = this.editableContainer.nativeElement.getBoundingClientRect().top;
    const page = Math.floor((window.innerHeight * 0.4 - top) / this.pagePitch);
    this.currentPage.set(Math.min(pages - 1, Math.max(0, page)));
  }

  goToPage(page: number) {
    const chrome = document.querySelector('.html-editor--chrome')?.getBoundingClientRect().height ?? 0;
    const top = this.editableContainer.nativeElement.getBoundingClientRect().top;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({
      top: window.scrollY + top + page * this.pagePitch - chrome - PAGE_PADDING_PX,
      behavior: calm ? 'auto' : 'smooth',
    });
  }

  /** Превью на узком экране уменьшается до ширины экрана — уже после раскладки. */
  private fitPreview() {
    const width = this.selectedPaperFormat()[this.cropFormat()] * (96 / 2.54);
    this.previewZoom.set(Math.min(1, (document.documentElement.clientWidth - 24) / width));
  }

  back() {
    if (this.previewState()) {
      this.previewState.set(false);
    } else {
      history.back();
    }
  }
}
